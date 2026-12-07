import { Notification, type INotification } from "./models/Notification";

const OBJECT_ID = /^[a-f\d]{24}$/i;
export const isObjectId = (v: unknown): v is string =>
  typeof v === "string" && OBJECT_ID.test(v);

/** What the app receives. Internal fields (dedupeKey, recipientUserId) stay on the server. */
export interface NotificationDto {
  id: string;
  type: INotification["type"];
  title: string;
  message: string;
  data: Record<string, string>;
  read: boolean;
  createdAt: string;
}

export function toDto(n: INotification): NotificationDto {
  return {
    id: n._id.toString(),
    type: n.type,
    title: n.title,
    message: n.message,
    data: n.data ?? {},
    read: n.readAt !== null && n.readAt !== undefined,
    createdAt: n.createdAt.toISOString(),
  };
}

const isDuplicateKey = (err: unknown) =>
  (err as { code?: number })?.code === 11000;

/** Stores a notification. Returns null when this (recipient, dedupeKey) already exists. */
export async function storeNotification(input: {
  recipientUserId: string;
  dedupeKey: string;
  type: INotification["type"];
  title: string;
  message: string;
  data?: Record<string, string>;
}): Promise<NotificationDto | null> {
  try {
    const doc = await Notification.create({ ...input, data: input.data ?? {} });
    return toDto(doc.toObject() as INotification);
  } catch (err) {
    if (isDuplicateKey(err)) return null;
    throw err;
  }
}

export const unreadCount = (userId: string): Promise<number> =>
  Notification.countDocuments({ recipientUserId: userId, readAt: null });

export async function listNotifications(
  userId: string,
  limit: number,
  cursor?: string,
): Promise<{ items: NotificationDto[]; nextCursor: string | null }> {
  const filter: Record<string, unknown> = { recipientUserId: userId };
  if (cursor) filter._id = { $lt: cursor };

  // one extra row tells us whether another page exists
  const rows = (await Notification.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean()) as INotification[];

  const page = rows.slice(0, limit);
  return {
    items: page.map(toDto),
    nextCursor:
      rows.length > limit ? page[page.length - 1]._id.toString() : null,
  };
}

/** Marks one notification read. Only the owner can; already-read or foreign ids change nothing. */
export async function markRead(userId: string, id: string): Promise<boolean> {
  const res = await Notification.updateOne(
    { _id: id, recipientUserId: userId, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return res.modifiedCount === 1;
}

export async function markAllRead(userId: string): Promise<number> {
  const res = await Notification.updateMany(
    { recipientUserId: userId, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return res.modifiedCount;
}
