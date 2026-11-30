import { createHash, randomBytes, randomUUID } from "node:crypto";
import FollowerInvitation, {
  FollowerInvitationStatus,
  IFollowerInvitation,
} from "../models/FollowerInvitations";
import Notification from "../models/Notification";
import UserDirectory from "../models/userDirectory";
import { notifyUser } from "../notifications/notify"; // adjust: this service's push helper (userId, {title, body}, data)
import { sendInvitationEmail } from "./inviteEmail";

import type {
  SagaCompleteEvent,
  UserSuccessEvent,
} from "../kafka/contracts/registration";
import FollowerRelationship from "../models/FollowerRelationship";

const NOTIFICATION_TYPE = "follower_invitation";
const MAX_FOLLOWERS = 10; // per registration
const MAX_FOLLOWERS_PER_REQUEST = 5; // per call of the invitation endpoint
const MAX_OUTSTANDING_PER_USER = 20; // pending invitations one user may have at a time
const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_EMAIL_ATTEMPTS = 5;
const RETRY_AFTER_MS = 60_000;
const OUTSTANDING = [
  "pending_registration",
  "pending_signup",
  "pending_acceptance",
];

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

/** Input comes from Kafka or from the API: validate, lowercase, de-duplicate and cap the follower list. */
function cleanFollowers(
  raw: unknown,
  max = MAX_FOLLOWERS,
): { name: string; email: string }[] {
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
    if (result.length === max) break;
  }
  return result;
}

/** Stores one invitation as "pending_registration". Returns null if it already exists (a replay or a duplicate). */
async function createInvitation(
  inviterUserId: string,
  name: string,
  email: string,
  sagaId: string,
): Promise<IFollowerInvitation | null> {
  try {
    return await FollowerInvitation.create({
      inviterUserId,
      inviteeName: name,
      inviteeEmail: email,
      status: "pending_registration",
      registrationSagaId: sagaId,
    });
  } catch (err) {
    if (isDuplicateKey(err)) return null;
    throw err;
  }
}

/* ------------------------------------------------------------------------------------------- *
 * Registration saga
 * ------------------------------------------------------------------------------------------- */

/** user-success: remember who the new user wants to invite. Nothing is sent yet, because the registration may still fail. */
export async function saveInvitations(event: UserSuccessEvent): Promise<void> {
  if (!OBJECT_ID_RE.test(event.userId)) return;

  for (const { name, email } of cleanFollowers(event.payload?.followers)) {
    await createInvitation(event.userId, name, email, event.userId); // the saga is identified by its user id
  }
}

/** saga-failure: the registration was rolled back, so the invitations must never be sent. */
export async function discardInvitations(userId: string): Promise<void> {
  if (!OBJECT_ID_RE.test(userId)) return;
  await FollowerInvitation.deleteMany({
    inviterUserId: userId,
    status: "pending_registration",
  });
}

/**
 * saga-complete: this user is registered. Two things happen:
 *   1. the invitations THEY sent go out (in-app notification, or an email if the follower has no account)
 *   2. invitations OTHER people sent to THEIR email address, still waiting for a signup, are delivered
 * Every step is conditional or idempotent, so a replayed event does nothing twice.
 */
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

/* ------------------------------------------------------------------------------------------- *
 * Invite from inside the app (POST /followers/invitations)
 * Same pipeline as the saga without the user-success step: create the invitation, then
 * dispatch it immediately with the very same function.
 * ------------------------------------------------------------------------------------------- */

export type InviteStatus =
  | DispatchOutcome
  | "already_invited" // an outstanding invitation to this email exists
  | "skipped_self"; // the user's own email
export interface InviteResult {
  email: string;
  status: InviteStatus;
}

export class InvitationError extends Error {
  constructor(
    public readonly code:
      | "INVITER_UNKNOWN"
      | "NO_VALID_FOLLOWERS"
      | "LIMIT_REACHED",
    message: string,
  ) {
    super(message);
  }
}

export async function inviteFollowers(
  inviterUserId: string,
  rawFollowers: { name: string; email: string }[],
): Promise<InviteResult[]> {
  // The inviter's name comes from OUR directory, never from the request: a client-supplied name
  // would let anyone send emails that say "<anything> invited you".
  const inviter = OBJECT_ID_RE.test(inviterUserId)
    ? await UserDirectory.findOne({ userId: inviterUserId }).lean()
    : null;
  if (!inviter) {
    throw new InvitationError(
      "INVITER_UNKNOWN",
      "Your profile has not been synced yet, try again later",
    );
  }

  // const followers = cleanFollowers(rawFollowers, MAX_FOLLOWERS_PER_REQUEST);
  const followers = rawFollowers;
  if (followers.length === 0) {
    throw new InvitationError(
      "NO_VALID_FOLLOWERS",
      "Provide at least one follower with a name and a valid email",
    );
  }

  const outstanding = await FollowerInvitation.countDocuments({
    inviterUserId,
    status: { $in: OUTSTANDING },
  });
  if (outstanding + followers.length > MAX_OUTSTANDING_PER_USER) {
    throw new InvitationError("LIMIT_REACHED", "Too many pending invitations");
  }

  const batchId = `manual-${randomUUID()}`; // unique per request, so a later re-invite is never blocked
  const results: InviteResult[] = [];

  for (const { name, email } of followers) {
    if (email === inviter.email) {
      results.push({ email, status: "skipped_self" });
      continue;
    }

    // The partial unique index on (inviter, email) rejects a second OUTSTANDING invitation.
    const invitation = await createInvitation(
      inviterUserId,
      name,
      email,
      batchId,
    );
    if (!invitation) {
      results.push({ email, status: "already_invited" });
      continue;
    }

    try {
      results.push({
        email,
        status: await dispatchInvitation(invitation, inviter.name),
      });
    } catch (err) {
      // e.g. the mail server is down: the invitation is stored and retryUnsentInvitations() resends it
      console.error(`[invitations] ${invitation._id} failed:`, err);
      results.push({ email, status: "queued" });
    }
  }
  return results;
}

export async function getInvitation(invitationId: string) {
  try {
    const invitation = await FollowerInvitation.findById({ invitationId });
    return invitation;
  } catch (err) {
    console.error("Error fetching invitation: ", err);
  }
}

export async function invitationAction(
  invitationId: string,
  inviteeUserId: string,
  status: "accepted" | "declined",
): Promise<IFollowerInvitation | null> {
  try {
    if (status === "accepted") {
      const invitation = await FollowerInvitation.findOneAndUpdate(
        { _id: invitationId, inviteeUserId },
        {
          $set: {
            status: status,
            ...(status === "accepted"
              ? { acceptedAt: new Date(), declinedAt: null }
              : { acceptedAt: null, declinedAt: new Date() }),
          },
        },
        {
          new: true,
          runValidators: true,
        },
      );

      return invitation;
    } else {
      await deleteInvitation(invitationId);
    }
  } catch (err) {
    console.error("Error with invitation response:", err);
    throw err;
  }
}

export async function deleteInvitation(invitationId: string) {
  try {
    await FollowerInvitation.findByIdAndDelete({ invitationId });
  } catch (err) {
    console.error("Error deleting invitation: ", err);
  }
}

/**
 * Resends invitation emails that failed temporarily (the API path has no Kafka redelivery to rely on).
 * Call it every minute from the service startup. Safe to run alongside the saga path.
 */
let sweeping = false;
export async function retryUnsentInvitations(): Promise<number> {
  if (sweeping) return 0;
  sweeping = true;
  try {
    const stale = await FollowerInvitation.find({
      status: "pending_signup",
      inviteEmailSentAt: null,
      inviteEmailAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
      updatedAt: { $lt: new Date(Date.now() - RETRY_AFTER_MS) }, // not one that is being sent right now
    }).limit(50);

    let handled = 0;
    for (const invitation of stale) {
      try {
        const inviter = await UserDirectory.findOne({
          userId: invitation.inviterUserId,
        }).lean();
        await dispatchInvitation(invitation, inviter?.name ?? "Someone");
        handled++;
      } catch (err) {
        console.error(`[invitations] retry of ${invitation._id} failed:`, err);
      }
    }
    return handled;
  } finally {
    sweeping = false;
  }
}

/* ------------------------------------------------------------------------------------------- *
 * Shared by both paths
 * ------------------------------------------------------------------------------------------- */

export type DispatchOutcome =
  | "notified" // the follower has an account: notification stored and pushed
  | "emailed" // no account yet: invitation email sent
  | "queued" // another worker is on it
  | "failed"; // the email address was rejected, it will not be retried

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
): Promise<DispatchOutcome> {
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
    if (claimed.modifiedCount !== 1) return "queued"; // another worker took it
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
    return "notified";
  }
  return (await emailInvitation(invitation, inviterName)) === "sent"
    ? "emailed"
    : "failed";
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

/**
 * The follower has no account yet: send the invitation email (status stays pending_signup).
 * Returns "sent" (now or earlier) or "gave_up" (bad address, or all attempts used). Throws on a temporary failure.
 */
async function emailInvitation(
  invitation: IFollowerInvitation,
  inviterName: string,
): Promise<"sent" | "gave_up"> {
  if (invitation.inviteEmailSentAt) return "sent";
  if ((invitation.inviteEmailAttempts ?? 0) >= MAX_EMAIL_ATTEMPTS)
    return "gave_up";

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
      return "gave_up";
    }
    throw err; // temporary problem: Kafka (saga) or the sweep (API) retries, at most MAX_EMAIL_ATTEMPTS times
  }

  await FollowerInvitation.updateOne(
    { _id: invitation._id },
    { $set: { inviteEmailSentAt: new Date() } },
  );
  return "sent";
}
