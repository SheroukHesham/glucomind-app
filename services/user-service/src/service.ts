import { AppError } from "./errors";
import {
  publishDeviceToken,
  publishRegistration,
  publishUserSettings,
} from "./Kafka/producers";
import { IAuthData } from "./interfaces";
import "./firebase";
import { getAuth } from "firebase-admin/auth";
import {
  deleteUserById,
  getUserById,
  saveUser,
  updateUser,
  verifyUserCredentials,
} from "./db";
import {
  DeviceTokenValue,
  isDevicePlatform,
} from "./Kafka/contracts/device-tokens";
import { isValidTimezone } from "./Kafka/contracts/user-settings";
import { DietSlice } from "./Kafka/contracts/registration";

export interface LoginResult {
  user: { id: string; name: string; email: string };
  firebaseToken: string;
}

export class UserService {
  constructor() {}

  async registerUser(registrationData: IAuthData & DietSlice) {
    const {
      age,
      dailyCalories,
      dietaryRestrictions,
      dislikedMeals,
      email,
      gender,
      likedMeals,
      medicalConditions,
      name,
      password,
    } = registrationData;

    const userData: IAuthData = {
      age,
      email,
      gender,
      name,
      password,
      status: "PENDING",
    };
    const user = await saveUser(userData);
    if (user) {
      const dietInfo: DietSlice = {
        age,
        dailyCalories,
        dietaryRestrictions,
        dislikedMeals,
        gender,
        likedMeals,
        medicalConditions,
      };
      publishRegistration("user-success", user._id, { payload: dietInfo });
    }
  }

  async login(credentials: {
    email: string;
    password: string;
  }): Promise<LoginResult> {
    const user = await verifyUserCredentials(credentials);
    if (!user)
      throw new AppError("Invalid email or password", "INVALID_CREDENTIALS");
    if (user.status === "PENDING")
      throw new AppError(
        "User Registration Pending, Try again after a few minutes.",
        "PENDING_USER",
      );

    const id = user._id.toString();
    const firebaseToken = await getAuth().createCustomToken(id);

    return {
      firebaseToken,
      user: { id, name: user.name, email: user.email },
    };
  }

  /**
   * Publishes the device token to Kafka. emergency-service and medication-service
   * each store their own copy. Call after login, on app start and on FCM token refresh.
   */
  async registerDevice(
    userId: string,
    device: { fcmToken: string; platform?: string; deviceId?: string },
  ): Promise<void> {
    const value: DeviceTokenValue = {
      userId,
      platform: isDevicePlatform(device.platform) ? device.platform : undefined,
      deviceId: device.deviceId,
      updatedAt: new Date().toISOString(),
    };
    await publishDeviceToken(device.fcmToken, value);
  }

  /** Publishes a tombstone: consumers delete the token. Call on logout. */
  async unregisterDevice(fcmToken: string): Promise<void> {
    await publishDeviceToken(fcmToken, null);
  }

  /**
   * Publishes the user's settings (currently the timezone) to Kafka.
   * Idempotent: the app calls it after login and on every start; consumers ignore unchanged values.
   */
  async updateSettings(
    userId: string,
    settings: { timezone: string },
  ): Promise<void> {
    if (!isValidTimezone(settings.timezone)) {
      throw new AppError("Invalid IANA timezone", "INVALID_TIMEZONE");
    }
    await publishUserSettings(userId, {
      timezone: settings.timezone,
      updatedAt: new Date().toISOString(),
    });
  }

  async getUser(userId: string) {
    try {
      const user = await getUserById(userId);
      if (!user) {
        throw new Error("User not found.");
      }
      return { email: user.email };
    } catch (error) {
      throw new Error(error);
    }
  }

  async updateUser({
    userData,
    userId,
  }: {
    userId: string;
    userData: IAuthData;
  }) {
    try {
      const user = await updateUser(userId, userData);
      return user;
    } catch (error) {
      throw new Error(error);
    }
  }

  async deleteUser(userId: string) {
    try {
      await deleteUserById(userId);
    } catch (error) {
      throw new Error(error);
    }
  }
}
