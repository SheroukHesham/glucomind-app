import { Schema, model } from "mongoose";
import { NOTIFICATION_TYPES, type NotificationType } from "../kafka/contracts/notifications";

export interface INotification {
  _id: { toString(): string };
  recipientUserId: string;
  dedupeKey: string;
  type: NotificationType;
  title: string;
  message: string;
  data: Record<string, string>;
  readAt: Date | null;
  createdAt: Date;
}

const schema = new Schema(
  {
    recipientUserId: { type: String, required: true },
    dedupeKey: { type: String, required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    data: { type: Schema.Types.Mixed, default: {} },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// One notification per cause and recipient: what makes redelivered Kafka events harmless.
schema.index({ recipientUserId: 1, dedupeKey: 1 }, { unique: true });
// The unread badge: count of { recipientUserId, readAt: null }.
schema.index({ recipientUserId: 1, readAt: 1 });
// The list, newest first, paged by _id.
schema.index({ recipientUserId: 1, _id: -1 });
// Housekeeping: the inbox keeps 90 days.
schema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export const Notification = model<INotification>("Notification", schema);
