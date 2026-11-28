const { Kafka } = require("kafkajs");
const { updateUserProfile, deleteUserById } = require("../models/userProfile");
const { enqueueFirstMealPlan } = require("../meal/firstPlanQueue");

const TOPIC = "registration";

const kafka = new Kafka({
  clientId: "recommender-service-registration",
  brokers: ["kafka:9092"],
});
const consumer = kafka.consumer({
  groupId: "recommender-service-registration",
});
const producer = kafka.producer();

async function publish(status, userId, data = {}) {
  await producer.send({
    topic: TOPIC,
    messages: [
      {
        key: userId, // same key as user-service: all events of one registration stay ordered
        value: JSON.stringify({
          status,
          userId,
          occurredAt: new Date().toISOString(),
          ...data,
        }),
      },
    ],
  });
}

async function onUserSuccess({ userId, payload }) {
  try {
    const p = payload ?? {};
    const preferences = {
      userId,
      age: Number(p.age) || 30,
      gender: p.gender,
      dailyCalories: p.dailyCalories || 2000,
      dietaryRestrictions: p.dietaryRestrictions || [],
      medicalConditions: p.medicalConditions || [],
      likedMeals: p.likedMeals || [],
      dislikedMeals: p.dislikedMeals || [],
    };

    console.log("[registration] user-success received:", preferences);
    await updateUserProfile(userId, preferences);

    await publish("recommendation-success", userId);
  } catch (err) {
    console.error("[registration] saving preferences failed:", err);
    await publish("recommendation-failure", userId, { error: err.message });
  }
}

async function onSagaFailure({ userId }) {
  console.log(
    "[registration] saga-failure: deleting recommender data of",
    userId,
  );
  await deleteUserById(userId);
}

async function onSagaComplete({ userId }) {
  console.log(
    "[registration] saga-complete: queueing first meal plan for",
    userId,
  );
  await enqueueFirstMealPlan(userId);
}

async function startRegistrationConsumer() {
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

      switch (event.status) {
        case "user-success":
          return onUserSuccess(event);
        case "saga-failure":
          return onSagaFailure(event);
        case "saga-complete":
          return onSagaComplete(event);
        default:
          return;
      }
    },
  });
}

module.exports = { startRegistrationConsumer };
