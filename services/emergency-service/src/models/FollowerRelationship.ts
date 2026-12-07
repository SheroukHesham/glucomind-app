import mongoose, { Schema } from "mongoose";

export interface IFollowerRelationship {
  patientUserId: mongoose.Types.ObjectId;
  followerUserId: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const followerRelationshipSchema = new Schema<IFollowerRelationship>(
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
  },
  {
    timestamps: true,
  },
);

followerRelationshipSchema.index(
  { patientUserId: 1, followerUserId: 1 },
  { unique: true },
);

const FollowerRelationship = mongoose.model(
  "FollowerRelationship",
  followerRelationshipSchema,
);

export async function getPatientFollowers(
  patientId: mongoose.Types.ObjectId,
): Promise<IFollowerRelationship[] | undefined> {
  try {
    const followers = await FollowerRelationship.find({
      patientUserId: patientId,
    }).lean<IFollowerRelationship[]>();

    return followers;
  } catch (error) {
    console.error("Error getting patient followers:", error);
    throw error;
  }
}
export default FollowerRelationship;
