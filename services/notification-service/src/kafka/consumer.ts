import { Kafka } from "kafkajs";
import { storeNotification, unreadCount } from "../inbox";
import { sendPush } from "../push/fcm";
import { sendToUser } from "../ws/hub";
import {
  isNotificationRequested,
  type NotificationRequestedEvent,
} from "./contracts/notifications";
import { TOPICS } from "./contracts/topics";

const kafka = new Kafka({
  clientId: "notification-service",
  brokers: [process.env.KAFKA_BROKER ?? "kafka:9092"],
});
const consumer = kafka.consumer({ groupId: "notification-service" });

/**
 * One event, three effects, in this order:
 *   1. store in the inbox   (the source of truth; idempotent through the unique dedupeKey)
 *   2. push live            (WebSocket: updates the badge and the list of open apps)
 *   3. push to the phone    (FCM: best effort, covers closed and background apps)
 *
 * Throwing makes Kafka redeliver, which is safe: step 1 turns a repeat into a no-op and the
 * early return below skips steps 2 and 3 for it. Only a failure in step 1 throws; steps 2
 * and 3 are logged and swallowed, because the notification is stored and the app shows it
 * the next time it loads the inbox.
 */
export async function handleNotificationRequested(
  event: NotificationRequestedEvent,
): Promise<void> {
  const stored = await storeNotification({
    recipientUserId: event.recipientUserId,
    dedupeKey: event.dedupeKey,
    type: event.type,
    title: event.title,
    message: event.message,
    data: event.data,
  });
  if (!stored) return; // already handled: do not notify twice

  try {
    sendToUser(event.recipientUserId, {
      type: "notification",
      notification: stored,
      unreadCount: await unreadCount(event.recipientUserId),
    });
  } catch (err) {
    console.error(
      `[notifications] live delivery to ${event.recipientUserId} failed:`,
      err,
    );
  }

  if (event.push === false) return;
  try {
    await sendPush(
      event.recipientUserId,
      { title: event.title, body: event.message },
      { ...event.data, type: event.type, notificationId: stored.id },
      event.priority ?? "normal",
    );
  } catch (err) {
    console.error(
      `[notifications] push to ${event.recipientUserId} failed:`,
      err,
    );
  }
}

export async function startNotificationConsumer(): Promise<void> {
  await consumer.connect();
  // fromBeginning: false, as in the registration consumers: a new group must not replay history.
  await consumer.subscribe({
    topic: TOPICS.NOTIFICATIONS,
    fromBeginning: false,
  });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;

      let event: unknown;
      try {
        event = JSON.parse(message.value.toString());
      } catch {
        return; // not JSON: skip it
      }
      if (!isNotificationRequested(event)) {
        console.warn("[notifications] dropped a malformed event");
        return;
      }
      await handleNotificationRequested(event);
    },
  });
}
