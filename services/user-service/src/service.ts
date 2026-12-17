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
} from "./models/db";
import {
  DeviceTokenValue,
  isDevicePlatform,
} from "./Kafka/contracts/device-tokens";
import { isValidTimezone } from "./Kafka/contracts/user-settings";
import { DietSlice, EmergencySlice } from "./Kafka/contracts/registration";
import { RegistrationAttempt } from "./models/registrationAttempt";

export interface LoginResult {
  user: { id: string; name: string; email: string };
  firebaseToken: string;
}
export interface IAuth {
  password: string;
  _id?: string;
  email: string;
  name: string;
  age: string;
  gender: "Male" | "Female";
  status: "PENDING" | "COMPLETED";
}

export interface IRegistration {
  auth: IAuth;
  diet: DietSlice;
  followers: EmergencySlice[];
}

export class UserService {
  constructor() {}

  async registerUser(registrationData: IRegistration) {
    const { auth, diet, followers } = registrationData;
    const user = await saveUser({ ...auth, status: "PENDING" });
    if (!user) throw new Error("User was not saved");

    const attempt = await RegistrationAttempt.create({
      userId: String(user._id),
    });

    await publishRegistration("user-success", user._id, {
      payload: {
        ...diet,
        age: Number(auth.age),
        gender: auth.gender,
        followers,
      },
    });
    return { registrationId: attempt._id };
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
      const { password, status, ...rest } = user;
      return { ...rest };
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
