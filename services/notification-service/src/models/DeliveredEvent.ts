import { Schema, model } from "mongoose";

const schema = new Schema({
  recipientUserId: { type: String, required: true },
  dedupeKey: { type: String, required: true },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 },
});
schema.index({ recipientUserId: 1, dedupeKey: 1 }, { unique: true });

export const DeliveredEvent = model("DeliveredEvent", schema);
