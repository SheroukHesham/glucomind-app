import { Kafka } from "kafkajs";
import {
  discardInvitations,
  handleSagaComplete,
  saveInvitations,
} from "../registration/followerInvitationService";
import {
  isRegistrationEvent,
  SagaCompleteEvent,
  UserSuccessEvent,
} from "./contracts/registration";

const TOPIC = "registration";
// Must differ from the glucose consumer's group, and must never change once deployed
// (a new group id forgets its offsets).
const GROUP_ID = "emergency-service-registration";

const kafka = new Kafka({
  clientId: "emergency-service-registration",
  brokers: (process.env.KAFKA_BROKERS ?? "kafka:9092").split(","),
});
const consumer = kafka.consumer({ groupId: GROUP_ID });

/**
 * Registration saga, emergency-service side:
 *   user-success  -> store the follower invitations as "pending_registration"
 *   saga-complete -> invite the followers (push or email) and link invitations addressed to the new user
 *   saga-failure  -> delete the invitations that were never sent
 * Every handler is idempotent: Kafka delivers at least once.
 */
export async function startRegistrationConsumer(): Promise<void> {
  await consumer.connect();
  await consumer.subscribe({ topic: TOPIC, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message, heartbeat }) => {
      if (!message.value) return;

      let event: unknown;
      try {
        event = JSON.parse(message.value.toString());
      } catch {
        return; // not JSON: skip it
      }
      if (!isRegistrationEvent(event)) return;

      switch (event.status) {
        case "user-success":
          return saveInvitations(event as UserSuccessEvent);
        case "saga-complete":
          return handleSagaComplete(event as SagaCompleteEvent, heartbeat);
        case "saga-failure":
          return discardInvitations(event.userId);
        default:
          return; // recommendation-* events are not for this service
      }
    },
  });
}
