import mongoose, { Schema, Document } from "mongoose";

export interface INotification extends Document {
  recipientUserId: mongoose.Types.ObjectId;

  type: string;
  title: string;
  message: string;

  data?: Record<string, unknown>;

  isRead: boolean;
  readAt?: Date;

  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    recipientUserId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "User",
      index: true,
    },

    type: {
      type: String,
      required: true,
      index: true,
    },

    title: {
      type: String,
      required: true,
    },

    message: {
      type: String,
      required: true,
    },

    data: {
      type: Schema.Types.Mixed,
      default: {},
    },

    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },

    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

notificationSchema.index({
  recipientUserId: 1,
  isRead: 1,
  createdAt: -1,
});

export default mongoose.model<INotification>(
  "Notification",
  notificationSchema,
);
