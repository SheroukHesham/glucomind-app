import express from "express";
import admin from "firebase-admin";
import { Kafka } from "kafkajs";
import { notifyUser } from "./notifications/notify";
import { startConsumers } from "./kafka/consumers";
import { startDeviceTokenSync } from "./kafka/deviceTokenConsumer";
import mongoose from "mongoose";
const app = express();

app.use(express.json());

// // Initialize Kafka consumer
// const kafka = new Kafka({
//   clientId: "emergency-service",
//   brokers: ["kafka:9092"],
// });
// const consumer = kafka.consumer({ groupId: "emergency-group" });

if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not defined");
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("✅ Connected to MongoDB"))
  .catch((err) => console.error("MongoDB connection error:", err));

// const run = async () => {
//   await consumer.connect();
//   await consumer.subscribe({
//     topic: "glucose-events",
//     fromBeginning: false,
//   });

//   await consumer.run({
//     eachMessage: async ({ message }) => {
//       const payload = JSON.parse(message.value.toString());
//       const { userId, glucoseLevel, trend, criticality } = payload;

//       if (!userId || !glucoseLevel) {
//         console.log(userId, glucoseLevel);
//         console.error("Missing required fields in message");
//         return;
//       }

//       // Example: Use criticality to customize notification
//       let notificationTitle = "🚨 Blood Glucose Alert";
//       let notificationBody = `Your blood glucose level is ${glucoseLevel} mg/dL. Please take action!`;

//       if (criticality === "slightly_abnormal") {
//         notificationTitle = "⚠️ Glucose Slightly Abnormal";
//         notificationBody = `Your glucose is ${glucoseLevel} mg/dL (${trend}). Monitor closely.`;
//       } else if (criticality === "high_low") {
//         notificationTitle = "❗ Glucose High/Low";
//         notificationBody = `Your glucose is ${glucoseLevel} mg/dL (${trend}). Take action if needed.`;
//       } else if (criticality === "critical") {
//         notificationTitle = "🚨 Critical Glucose Alert";
//         notificationBody = `CRITICAL: ${glucoseLevel} mg/dL (${trend}). Seek help immediately!`;
//       }

//       notifyUser(userId, { title: notificationTitle, body: notificationBody });
//     },
//   });
// };

// run().catch(console.error);

startConsumers();
startDeviceTokenSync();
app.listen(3003, () => console.log("Emergency Service Running on Port 3003"));
