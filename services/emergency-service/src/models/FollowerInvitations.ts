import mongoose, { Schema, Document } from "mongoose";

export type FollowerInvitationStatus =
  | "pending_registration" //Inviter has not completed registration yet
  | "pending_signup" //Invitation email has been sent; follower hasn't registered
  | "pending_acceptance" //Follower registered; waiting for their response
  | "accepted" //Follower accepted
  | "declined" //Follower declined
  | "cancelled"; //Inviter cancelled it

export interface IFollowerInvitation extends Document {
  inviterUserId: mongoose.Types.ObjectId;
  inviteeName: string;
  inviteeEmail: string;
  inviteeUserId?: mongoose.Types.ObjectId;

  status: FollowerInvitationStatus;

  invitationTokenHash?: string;
  expiresAt?: Date;

  // NEW: invitation email bookkeeping, so a retry never sends twice and a bad address stops retrying
  inviteEmailSentAt?: Date | null;
  inviteEmailAttempts: number;

  acceptedAt?: Date;
  declinedAt?: Date;

  registrationSagaId: string; // the inviter's user id (the saga is identified by its user)

  createdAt: Date;
  updatedAt: Date;
}

const followerInvitationSchema = new Schema<IFollowerInvitation>(
  {
    inviterUserId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "User",
      index: true,
    },

    inviteeName: {
      type: String,
      required: true,
      trim: true,
    },

    inviteeEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },

    inviteeUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    status: {
      type: String,
      enum: [
        "pending_registration",
        "pending_signup",
        "pending_acceptance",
        "accepted",
        "declined",
        "cancelled",
      ],
      default: "pending_registration",
      required: true,
      index: true,
    },

    invitationTokenHash: {
      type: String,
      select: false,
    },

    expiresAt: {
      type: Date,
      default: null,
    },

    // NEW
    inviteEmailSentAt: {
      type: Date,
      default: null,
    },
    inviteEmailAttempts: {
      type: Number,
      default: 0,
    },

    acceptedAt: {
      type: Date,
      default: null,
    },

    declinedAt: {
      type: Date,
      default: null,
    },

    registrationSagaId: {
      type: String,
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

// Useful for finding outstanding invitations for an email.
followerInvitationSchema.index({
  inviteeEmail: 1,
  status: 1,
});

// NEW: one invitation per (registration, email). A replayed Kafka event can never create a second one.
followerInvitationSchema.index(
  { registrationSagaId: 1, inviteeEmail: 1 },
  { unique: true },
);

// Prevent duplicate outstanding invitations from the same user
// to the same email.
followerInvitationSchema.index(
  { inviterUserId: 1, inviteeEmail: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: ["pending_registration", "pending_signup", "pending_acceptance"],
      },
    },
  },
);

export default mongoose.model<IFollowerInvitation>(
  "FollowerInvitation",
  followerInvitationSchema,
);
