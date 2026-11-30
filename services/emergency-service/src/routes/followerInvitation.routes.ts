import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth"; // Firebase ID-token check that sets res.locals.userId
import {
  getInvitation,
  invitationAction,
  InvitationError,
  inviteFollowers,
} from "../registration/followerInvitationService";
import Notification from "../models/Notification";
import {
  createRelationship,
  deleteRelationship,
  getRelationship,
} from "../registration/followerRelationshipService";

const STATUS_BY_CODE = {
  NO_VALID_FOLLOWERS: 400,
  INVITER_UNKNOWN: 409,
  LIMIT_REACHED: 429,
} as const;

export function createFollowerInvitationRouter(): Router {
  const router = Router();

  // POST /followers/invitations (send follower invitation)
  //   Authorization: Bearer <Firebase ID token>
  //   { "followers": [ { "follower": { "name": "Mona", "email": "mona@example.com" } } ] }   (max 5)
  // 201 { "results": [ { "email": "...", "status": "notified|emailed|queued|failed|already_invited|skipped_self" } ] }
  router.post(
    "/followers/invite",
    requireAuth,
    async (req, res): Promise<void> => {
      try {
        const results = await inviteFollowers(
          res.locals.userId,
          req.body?.followers,
        );
        res.status(201).json({ results });
      } catch (err) {
        if (err instanceof InvitationError) {
          res
            .status(STATUS_BY_CODE[err.code])
            .json({ error: err.message, code: err.code });
          return;
        }
        console.error("Inviting followers failed:", err);
        res.status(500).json({ error: "Internal server error" });
      }
    },
  );

  //   Authorization: Bearer <Firebase ID token>
  //  only hit by recipient
  // body: {invitationId:string ,status: "accept" | "decline}
  router.put("/followers/invite/response", requireAuth, async (req, res) => {
    try {
      const invitationDetails = await getInvitation(req.body?.invitationId);
      if (invitationDetails.inviteeUserId !== res.locals.userId) {
        res.status(403).json({ message: "Forbidden Request" });
        console.error("Forbidden invitation response request");
      }

      if (req.body?.status !== "accepted" || req.body?.status !== "declined")
        throw new Error("Invalid status");
      const invitation = await invitationAction(
        req.body?.invitationId,
        res.locals.userId,
        req.body?.status,
      );
      if (invitation?.status === "accepted") {
        const relationship = await createRelationship(
          invitation.inviterUserId,
          invitation.inviteeUserId,
        );
        //todo: if created successfully, delete from invitations
        res.status(201).json({ invitation, relationship });
      }
    } catch (err) {
      if (err instanceof InvitationError) {
        res
          .status(STATUS_BY_CODE[err.code])
          .json({ error: err.message, code: err.code });
        return;
      }
      console.error("Inviting followers failed:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // Authorization: Bearer <FCM Token>
  // body {invitationId:string}
  // only allowed by inviter
  router.delete("/followers/invite/cancel", requireAuth, async (req, res) => {
    try {
      const invitationDetails = await getInvitation(req.body?.invitationId);
      if (invitationDetails.inviterUserId !== res.locals.userId) {
        res.status(403).json({ message: "Forbidden Request" });
        console.error("Forbidden invitation response request");
      }
      if (req.body?.status !== "accept" || req.body?.status !== "decline")
        throw new Error("Invalid status");
      const invitation = await invitationAction(
        req.body?.invitationId,
        res.locals.userId,
        req.body?.status,
      );
      if (invitation.status === "accepted") {
        const relationship = await createRelationship(
          invitation.inviterUserId,
          invitation.inviteeUserId,
        );
        res.status(201).json({ invitation, relationship });
      }
    } catch (err) {
      if (err instanceof InvitationError) {
        res
          .status(STATUS_BY_CODE[err.code])
          .json({ error: err.message, code: err.code });
        return;
      }
      console.error("Inviting followers failed:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // Authorization: Bearer <FCM Token>
  router.delete("/relationship/:id", requireAuth, async (req, res) => {
    try {
      const uid = res.locals.userId;
      const relationshipId = req.params.id as string;
      const { patientUserId, followerUserId } =
        await getRelationship(relationshipId);
      if (
        uid !== patientUserId.toString() ||
        uid !== followerUserId.toString()
      ) {
        res.status(403).json({ message: "Forbidden request" });
        return;
      }
      await deleteRelationship(relationshipId);
    } catch (error) {
      console.error("Error deleting relationship: ", error);
    }
  });

  router.get(`/notifications/:userId`, async (req, res) => {
    try {
      const userId = req.params.userId;
      const notifications = await Notification.find({
        recipientUserId: userId,
      });
      return res.json(notifications);
    } catch (err) {
      console.error("Error getting notifications: ", err);
      res.status(500).json({ error: "Error retrieving notifications." });
    }
  });

  return router;
}
