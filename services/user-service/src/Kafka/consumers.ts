import { Kafka } from "kafkajs";
import { activateUser, deleteUserById, updateUser } from "../models/db";
import { publishRegistration } from "./producers";
import { isRegistrationEvent } from "./contracts/registration";
import { RegistrationAttempt } from "../models/registrationAttempt";

const TOPIC = "registration";

const kafka = new Kafka({
  clientId: "user-service-registration",
  brokers: ["kafka:9092"],
});
const consumer = kafka.consumer({
  groupId: "user-service-registration",
});
const producer = kafka.producer();

async function onRecommendationSuccess({ userId }: { userId: string }) {
  try {
    console.log("[registration] recommendation-success received:", userId);
    const { email, name } = await activateUser(userId); // pending -> active
    await publishRegistration("saga-complete", userId, {
      user: { email, name },
    });
  } catch (err) {
    console.error("[registration] activating user failed:", err);
    await publishRegistration("saga-failure", userId, {
      error: err.message,
    });
  }
}

async function onRecommendationFailure({
  userId,
  error,
}: {
  userId: string;
  error: string;
}) {
  console.log(
    "[registration] recommender-failure: deleting user data of",
    userId,
  );
  await deleteUserById(userId);
  await publishRegistration("saga-failure", userId, {
    error: error,
  });
}

export async function startRegistrationConsumer() {
  await producer.connect();
  await consumer.connect();
  await consumer.subscribe({ topic: TOPIC, fromBeginning: true });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;

      let event;
      try {
        event = JSON.parse(message.value.toString());
      } catch {
        return; // not JSON: skip it
      }
      if (!event || typeof event.userId !== "string") return;
      if (!isRegistrationEvent(event)) return;

      switch (event.status) {
        case "recommendation-failure":
          await onRecommendationFailure({
            userId: event.userId,
            error: event.error,
          });

          break;
        case "recommendation-success":
          await onRecommendationSuccess({ userId: event.userId });
          break;
        case "saga-complete":
          await RegistrationAttempt.updateOne(
            { userId: event.userId, status: "pending" },
            { $set: { status: "complete" } },
          );
          break;
        case "saga-failure":
          await RegistrationAttempt.updateOne(
            { userId: event.userId, status: "pending" },
            {
              $set: {
                status: "failed",
                error:
                  "We couldn't finish setting up your account. Please try again.",
              },
            },
          );
          break;
        default:
          break;
      }
    },
  });
}
