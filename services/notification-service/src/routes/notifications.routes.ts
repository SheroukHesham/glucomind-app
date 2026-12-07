import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import {
  isObjectId,
  listNotifications,
  markAllRead,
  markRead,
  unreadCount,
} from "../inbox";
import { sendToUser } from "../ws/hub";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

export function createNotificationRouter(): Router {
  const router = Router();

  // GET /notifications?limit=20&cursor=<id>
  //   -> { items: [...newest first], nextCursor: string | null, unreadCount }
  router.get("/notifications", requireAuth, async (req, res): Promise<void> => {
    try {
      const userId = res.locals.userId as string;
      const requested = Number(req.query.limit ?? DEFAULT_LIMIT);
      const limit = Number.isInteger(requested)
        ? Math.min(Math.max(requested, 1), MAX_LIMIT)
        : DEFAULT_LIMIT;

      const cursor = req.query.cursor;
      if (cursor !== undefined && !isObjectId(cursor)) {
        res.status(400).json({ error: "Invalid cursor" });
        return;
      }

      const [page, count] = await Promise.all([
        listNotifications(userId, limit, cursor as string | undefined),
        unreadCount(userId),
      ]);
      res.json({ ...page, unreadCount: count });
    } catch (err) {
      console.error("Listing notifications failed:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // GET /notifications/unread-count -> { unreadCount }
  router.get(
    "/notifications/unread-count",
    requireAuth,
    async (_req, res): Promise<void> => {
      try {
        res.json({
          unreadCount: await unreadCount(res.locals.userId as string),
        });
      } catch (err) {
        console.error("Counting notifications failed:", err);
        res.status(500).json({ error: "Internal server error" });
      }
    },
  );

  // POST /notifications/read-all -> { unreadCount: 0 }
  router.post(
    "/notifications/read-all",
    requireAuth,
    async (_req, res): Promise<void> => {
      try {
        const userId = res.locals.userId as string;
        await markAllRead(userId);
        const count = await unreadCount(userId);
        sendToUser(userId, { type: "unread-count", unreadCount: count }); // the user's other devices
        res.json({ unreadCount: count });
      } catch (err) {
        console.error("Marking all notifications read failed:", err);
        res.status(500).json({ error: "Internal server error" });
      }
    },
  );

  // POST /notifications/:id/read -> { unreadCount }   (idempotent: reading twice is fine)
  router.post(
    "/notifications/:id/read",
    requireAuth,
    async (req, res): Promise<void> => {
      try {
        const userId = res.locals.userId as string;
        const { id } = req.params;
        if (!isObjectId(id)) {
          res.status(400).json({ error: "Invalid id" });
          return;
        }
        await markRead(userId, id);
        const count = await unreadCount(userId);
        sendToUser(userId, { type: "unread-count", unreadCount: count });
        res.json({ unreadCount: count });
      } catch (err) {
        console.error("Marking a notification read failed:", err);
        res.status(500).json({ error: "Internal server error" });
      }
    },
  );

  return router;
}
