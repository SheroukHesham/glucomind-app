const mongoose = require("mongoose");

/** This service's own copy of per-user settings, synced from the "user-settings" topic. */
const userProfileSchema = new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
  age: { type: String, required: true },
  gender: { type: String, required: true, enum: ["Male", "Female"] },
  dailyCalories: { type: Number, required: true },
  dietaryRestrictions: [{ type: String }],
  medicalConditions: [{ type: String }],
  likedMeals: [{ type: String }],
  dislikedMeals: [{ type: String }],
});

const UserProfile = mongoose.model("UserProfile", userProfileSchema);

async function saveUser(userdata) {
  try {
    const user = new UserProfile(userdata);
    const savedUser = await user.save();
    return savedUser;
  } catch (error) {
    console.error("Error saving user profile. ", error);
  }
}

async function updateUserProfile(userId, updatedData) {
  try {
    const updatedUser = await UserProfile.updateOne(
      { userId: userId },
      { $set: updatedData },
      {
        upsert: true,
      },
    );
    if (updatedUser) {
      return updatedUser;
    }
  } catch (error) {
    console.error("Error updating user:", error);
  }
}

async function getUserById(userId) {
  try {
    const user = await UserProfile.findOne({ userId: userId });
    if (user) {
      return user;
    } else {
      return null;
    }
  } catch (error) {
    console.error("Error retrieving user:", error);
  }
}

async function deleteUserById(userId) {
  try {
    const deletedUser = await UserProfile.deleteOne({ userId: userId });
    if (deletedUser) {
      return deletedUser;
    }
  } catch (error) {
    console.error("Error deleting user:", error);
  }
}

module.exports = {
  UserProfile,
  deleteUserById,
  getUserById,
  saveUser,
  updateUserProfile,
};
