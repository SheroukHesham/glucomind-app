import { Schema } from "mongoose";

const followerRelationshipSchema = new Schema(
  {
    patientUserId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "User",
      index: true,
    },

    followerUserId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "User",
      index: true,
    },

    invitationId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "FollowerInvitation",
    },

    status: {
      type: String,
      enum: ["active", "revoked"],
      default: "active",
    },

    acceptedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  },
);

followerRelationshipSchema.index(
  { patientUserId: 1, followerUserId: 1 },
  { unique: true },
);
