import mongoose, { Schema, Document } from "mongoose";

/**
 * This service's own copy of "who is a registered user", built from saga-complete events.
 * It answers one question: is this email already a user, and what is their id?
 */
export interface IUserDirectory extends Document {
  userId: mongoose.Types.ObjectId;
  email: string;
  name: string;
}

const userDirectorySchema = new Schema<IUserDirectory>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, unique: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

export default mongoose.model<IUserDirectory>(
  "UserDirectory",
  userDirectorySchema,
);
