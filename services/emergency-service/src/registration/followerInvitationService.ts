import { createHash, randomBytes } from "node:crypto";
import FollowerInvitation, {
  IFollowerInvitation,
} from "../models/FollowerInvitations";
import Notification from "../models/Notification";
import UserDirectory from "../models/userDirectory";
import { notifyUser } from "../notifications/notify";
import { sendInvitationEmail } from "./inviteEmail";
import type {
  SagaCompleteEvent,
  UserSuccessEvent,
} from "../kafka/contracts/registration";

const NOTIFICATION_TYPE = "follower_invitation";
const MAX_FOLLOWERS = 10;
const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_EMAIL_ATTEMPTS = 5;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

const isDuplicateKey = (err: unknown): boolean =>
  (err as { code?: number })?.code === 11000;

const isPermanentMailError = (err: unknown): boolean => {
  const e = err as { code?: string; responseCode?: number };
  return (
    e?.code === "EENVELOPE" ||
    (typeof e?.responseCode === "number" && e.responseCode >= 500)
  );
};

const normalizeEmail = (value: unknown): string => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && EMAIL_RE.test(email) ? email : "";
};

/** Messages come from Kafka: validate, lowercase, de-duplicate and cap the follower list. */
function cleanFollowers(raw: unknown): { name: string; email: string }[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: { name: string; email: string }[] = [];
  for (const item of raw) {
    const follower = (
      item as { follower?: { name?: unknown; email?: unknown } }
    )?.follower;
    const name =
      typeof follower?.name === "string"
        ? follower.name.trim().slice(0, 100)
        : "";
    const email = normalizeEmail(follower?.email);
    if (!name || !email || seen.has(email)) continue;
    seen.add(email);
    result.push({ name, email });
    if (result.length === MAX_FOLLOWERS) break;
  }
  return result;
}

/* ------------------------------------------------------------------------------------------- *
 * user-success: remember who the new user wants to invite. Nothing is sent yet, because the
 * registration may still fail.
 * ------------------------------------------------------------------------------------------- */
export async function saveInvitations(event: UserSuccessEvent): Promise<void> {
  console.log(event.payload);
  if (!OBJECT_ID_RE.test(event.userId)) return;
  const followers = event.payload?.followers;

  console.log(
    `[invitations] user-success ${event.userId}: ${followers.length} follower(s)`,
  );

  for (const follower of followers) {
    const { email, name } = follower;
    try {
      await FollowerInvitation.create({
        inviterUserId: event.userId,
        inviteeName: name,
        inviteeEmail: email,
        status: "pending_registration",
        registrationSagaId: event.userId, // the saga is identified by its user id
      });
    } catch (err) {
      if (!isDuplicateKey(err)) throw err; // a replayed event: already stored
    }
  }
}

/* ------------------------------------------------------------------------------------------- *
 * saga-failure: the registration was rolled back, so the invitations must never be sent.
 * ------------------------------------------------------------------------------------------- */
export async function discardInvitations(userId: string): Promise<void> {
  if (!OBJECT_ID_RE.test(userId)) return;
  await FollowerInvitation.deleteMany({
    inviterUserId: userId,
    status: "pending_registration",
  });
}

/* ------------------------------------------------------------------------------------------- *
 * saga-complete: this user is registered. Two things happen:
 *   1. the invitations THEY sent go out (in-app notification, or an email if the follower has no account)
 *   2. invitations OTHER people sent to THEIR email address, still waiting for a signup, are delivered
 * Every step is conditional or idempotent, so a replayed event does nothing twice.
 * ------------------------------------------------------------------------------------------- */
export async function handleSagaComplete(
  event: SagaCompleteEvent,
  heartbeat: () => Promise<void>,
): Promise<void> {
  const { userId } = event;
  const email = normalizeEmail(event.user?.email);
  const name = (event.user?.name ?? "").trim() || "Someone";
  if (!OBJECT_ID_RE.test(userId) || !email) {
    console.error(
      "[invitations] saga-complete without a usable user, skipped:",
      userId,
    );
    return;
  }

  // Register the user in the directory BEFORE looking at anyone's invitations (see the race note below).
  await rememberUser(userId, email, name);

  const failures: unknown[] = [];

  // nobody invites themselves
  await FollowerInvitation.deleteMany({
    inviterUserId: userId,
    inviteeEmail: email,
    status: "pending_registration",
  });

  // 1. invitations this user sent. "pending_signup" is included so a crashed or failed run is resumed.
  const outgoing = await FollowerInvitation.find({
    inviterUserId: userId,
    status: { $in: ["pending_registration", "pending_signup"] },
  });
  for (const invitation of outgoing) {
    try {
      await dispatchInvitation(invitation, name);
    } catch (err) {
      failures.push(err);
      console.error(`[invitations] ${invitation._id} failed:`, err);
    }
    await heartbeat(); // mail servers can be slow: keep the consumer alive in the group
  }

  // 2. invitations addressed to this user's email
  const incoming = await FollowerInvitation.find({
    inviteeEmail: email,
    status: "pending_signup",
  });
  for (const invitation of incoming) {
    try {
      const inviter = await UserDirectory.findOne({
        userId: invitation.inviterUserId,
      }).lean();
      await deliverToRegisteredUser(
        invitation,
        userId,
        inviter?.name ?? "Someone",
      );
    } catch (err) {
      failures.push(err);
      console.error(`[invitations] ${invitation._id} failed:`, err);
    }
    await heartbeat();
  }
  console.log(
    `[invitations] saga-complete ${userId}: ${outgoing.length} outgoing, ${incoming.length} incoming`,
  );

  // Throwing makes Kafka redeliver the event; everything above is safe to run again.
  if (failures.length > 0) {
    throw new Error(
      `${failures.length} invitation(s) failed, the event will be retried`,
    );
  }
}

async function rememberUser(
  userId: string,
  email: string,
  name: string,
): Promise<void> {
  try {
    await UserDirectory.updateOne(
      { userId },
      { $set: { email, name } },
      { upsert: true },
    );
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    // the email already belonged to another user id (an old account): the newest registration wins
    await UserDirectory.updateOne(
      { email },
      { $set: { userId, name } },
      { upsert: true },
    );
  }
}

/**
 * Race note: the inviter's saga-complete and the follower's can be processed at the same moment by
 * different consumers. Both sides therefore write first and look second:
 *   inviter:  claim (-> pending_signup), THEN look the follower up in the directory
 *   follower: add themselves to the directory, THEN look for pending_signup invitations
 * Whatever the interleaving, at least one side sees the other, and the conditional status updates
 * guarantee only one of them delivers.
 */
async function dispatchInvitation(
  invitation: IFollowerInvitation,
  inviterName: string,
): Promise<void> {
  if (invitation.status === "pending_registration") {
    const claimed = await FollowerInvitation.updateOne(
      { _id: invitation._id, status: "pending_registration" },
      {
        $set: {
          status: "pending_signup",
          expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        },
      },
    );
    if (claimed.modifiedCount !== 1) return; // another worker took it
  }

  const invitee = await UserDirectory.findOne({
    email: invitation.inviteeEmail,
  }).lean();
  if (invitee) {
    await deliverToRegisteredUser(
      invitation,
      String(invitee.userId),
      inviterName,
    );
    return;
  }
  await emailInvitation(invitation, inviterName);
}

/** The follower already has an account: persist an in-app notification and push it. */
async function deliverToRegisteredUser(
  invitation: IFollowerInvitation,
  inviteeUserId: string,
  inviterName: string,
): Promise<void> {
  const invitationId = String(invitation._id);
  const title = "New follower invitation";
  const message = `${inviterName} invited you to be their follower.`;

  // 1. persist (a unique index on recipient + type + data.invitationId makes this idempotent)
  try {
    await Notification.create({
      recipientUserId: inviteeUserId,
      type: NOTIFICATION_TYPE,
      title,
      message,
      data: {
        invitationId,
        inviterUserId: String(invitation.inviterUserId),
        inviterName,
      },
    });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }

  // 2. move the status exactly once
  const moved = await FollowerInvitation.updateOne(
    { _id: invitation._id, status: "pending_signup" },
    { $set: { status: "pending_acceptance", inviteeUserId } },
  );

  // 3. push only for the worker that moved it. Best effort: the notification is already stored,
  //    and a user who just registered may not have a device token yet.
  if (moved.modifiedCount === 1) {
    await notifyUser(
      inviteeUserId,
      { title, body: message },
      { type: NOTIFICATION_TYPE, invitationId },
    ).catch((err: unknown) =>
      console.error(`[invitations] push for ${invitationId} failed:`, err),
    );
  }
}

/** The follower has no account yet: send the invitation email (status stays pending_signup). */
async function emailInvitation(
  invitation: IFollowerInvitation,
  inviterName: string,
): Promise<void> {
  if (invitation.inviteEmailSentAt) return;
  if ((invitation.inviteEmailAttempts ?? 0) >= MAX_EMAIL_ATTEMPTS) return; // gave up earlier

  // Only the hash is stored, so a retry simply issues a new token.
  const token = randomBytes(32).toString("base64url");
  await FollowerInvitation.updateOne(
    { _id: invitation._id },
    {
      $set: {
        invitationTokenHash: createHash("sha256").update(token).digest("hex"),
      },
      $inc: { inviteEmailAttempts: 1 },
    },
  );

  try {
    await sendInvitationEmail({
      to: invitation.inviteeEmail,
      inviteeName: invitation.inviteeName,
      inviterName,
      token,
    });
  } catch (err) {
    if (isPermanentMailError(err)) {
      // a bad address will never work: stop retrying
      await FollowerInvitation.updateOne(
        { _id: invitation._id },
        { $set: { inviteEmailAttempts: MAX_EMAIL_ATTEMPTS } },
      );
      console.error(
        `[invitations] ${invitation._id}: the address was rejected, not retrying`,
      );
      return;
    }
    throw err; // temporary problem: Kafka redelivers, at most MAX_EMAIL_ATTEMPTS times
  }

  await FollowerInvitation.updateOne(
    { _id: invitation._id },
    { $set: { inviteEmailSentAt: new Date() } },
  );
}
