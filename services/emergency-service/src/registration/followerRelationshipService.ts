import mongoose from "mongoose";
import FollowerRelationship, {
  IFollowerRelationship,
} from "../models/FollowerRelationship";

export async function createRelationship(
  patientUserId: mongoose.Types.ObjectId,
  followerUserId: mongoose.Types.ObjectId,
) {
  try {
    await FollowerRelationship.updateOne(
      { patientUserId, followerUserId },
      {
        patientUserId,
        followerUserId,
      },
      { upsert: true },
    );
  } catch (error) {
    console.error("Error creating relationship: ", error);
  }
}

export async function getRelationship(relationshipId: string) {
  try {
    const relationship = await FollowerRelationship.findById({
      relationshipId,
    });
    return relationship;
  } catch (err) {
    console.error("Cannot fetch relationship: ", err);
  }
}

export async function deleteRelationship(relationshipId: string) {
  try {
    await FollowerRelationship.findByIdAndDelete({ relationshipId });
  } catch (error) {
    console.error("Error deleting relationship: ", error);
  }
}
