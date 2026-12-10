// overwritten by scripts/sync-contracts.sh.

/** Every Kafka topic in the system. Must match infra/kafka/create-topics.sh. */
export const TOPICS = {
  GLUCOSE_EVENTS: "glucose-events",
  DEVICE_TOKENS: "device-tokens",
  USER_SETTINGS: "user-settings",
  REGISTRATION: "registration",
  NOTIFICATIONS: "notifications",
} as const;

export type Topic = (typeof TOPICS)[keyof typeof TOPICS];
