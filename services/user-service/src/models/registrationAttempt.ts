import { Schema, model } from "mongoose";
import { randomUUID } from "crypto";

const schema = new Schema({
  _id: { type: String, default: () => randomUUID() },
  userId: { type: String, required: true, index: true },
  status: {
    type: String,
    enum: ["pending", "complete", "failed"],
    default: "pending",
  },
  error: { type: String },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 }, // TTL: auto-delete after 1h
});

export const RegistrationAttempt = model("RegistrationAttempt", schema);
