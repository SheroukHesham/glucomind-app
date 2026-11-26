import { createKafka } from "./client";
import { TOPICS, Topic } from "./contracts/topics";
import {
  DEVICE_TOKEN_TOPIC,
  DeviceTokenValue,
} from "./contracts/device-tokens";
import {
  USER_SETTINGS_TOPIC,
  UserSettingsValue,
} from "./contracts/user-settings";
import {
  EventData,
  RegistrationEvent,
  RegistrationStatus,
} from "./contracts/registration";

const producer = createKafka("producer").producer();
let connecting: Promise<void> | null = null;

function ensureConnected(): Promise<void> {
  connecting ??= producer.connect().catch((err: unknown) => {
    connecting = null; // allow a retry on the next call
    throw err;
  });
  return connecting;
}

/** value === null publishes a tombstone (deletes the key from a compacted topic). */
async function send(topic: Topic, key: string, value: unknown): Promise<void> {
  await ensureConnected();
  await producer.send({
    topic,
    messages: [{ key, value: value === null ? null : JSON.stringify(value) }],
  });
  console.log("sent");
}

export async function publishRegistration<S extends RegistrationStatus>(
  status: S,
  userId: string,
  data: EventData<S>,
): Promise<void> {
  const event = {
    status,
    userId,
    occurredAt: new Date().toISOString(),
    ...data,
  } as RegistrationEvent;
  try {
    await send(TOPICS.REGISTRATION, userId, event);
  } catch (error) {
    console.log(error);
  }
}

/**
 * Registers/updates a device token (value) or removes it (null).
 * Consumed by emergency-service and medication-service, which keep their own copies.
 */
export async function publishDeviceToken(
  token: string,
  value: DeviceTokenValue | null,
): Promise<void> {
  await send(DEVICE_TOKEN_TOPIC, token, value);
}

/** Consumed by medication-service and recommender-service (each keeps its own copy). */
export async function publishUserSettings(
  userId: string,
  value: UserSettingsValue,
): Promise<void> {
  await send(USER_SETTINGS_TOPIC, userId, value);
}

export async function disconnectProducer(): Promise<void> {
  connecting = null;
  await producer.disconnect();
}
