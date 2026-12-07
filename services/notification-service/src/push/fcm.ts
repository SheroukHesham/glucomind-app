import { getMessaging } from "firebase-admin/messaging";
import { DeviceToken } from "../models/DeviceToken";

const FCM_MULTICAST_LIMIT = 500;
const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

/**
 * Sends a phone push to every device of the user. Returns how many devices accepted it.
 * Never throws for a bad token: the notification is already stored in the inbox, the push
 * is the best-effort part.
 */
export async function sendPush(
  userId: string,
  notification: { title: string; body: string },
  data: Record<string, string>,
  priority: "high" | "normal",
): Promise<number> {
  const tokens: string[] = await DeviceToken.find({ userId }).distinct("token");
  if (tokens.length === 0) return 0;

  const dead: string[] = [];
  let delivered = 0;

  for (let i = 0; i < tokens.length; i += FCM_MULTICAST_LIMIT) {
    const batch = tokens.slice(i, i + FCM_MULTICAST_LIMIT);
    const result = await getMessaging().sendEachForMulticast({
      tokens: batch,
      notification,
      data, // FCM requires string values
      android: { priority },
      apns: { headers: { "apns-priority": priority === "high" ? "10" : "5" } },
    });
    delivered += result.successCount;

    result.responses.forEach((response, index) => {
      const code = response.error?.code;
      if (!code) return;
      const malformed =
        code === "messaging/invalid-argument" && result.successCount > 0;
      if (DEAD_TOKEN_CODES.has(code) || malformed) dead.push(batch[index]);
      else console.error(`[push] FCM error for user ${userId}: ${code}`);
    });
  }

  if (dead.length > 0) await DeviceToken.deleteMany({ token: { $in: dead } });
  return delivered;
}
