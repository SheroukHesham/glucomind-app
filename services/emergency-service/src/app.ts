import express from "express";
import mongoose from "mongoose";
import { createFollowerInvitationRouter } from "./routes/followerInvitation.routes";
import { startConsumers } from "./kafka/consumers";
import { startDeviceTokenSync } from "./kafka/deviceTokenConsumer";

const app = express();

app.use(express.json());

// MongoDB connection
async function startServer(): Promise<void> {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is not defined");
    }

    await mongoose.connect(process.env.MONGO_URI);
    console.log("✅ Connected to MongoDB");

    // Mount emergency-service routes
    app.use("/", createFollowerInvitationRouter());

    // Start Kafka consumers only after MongoDB is connected
    await startConsumers();
    await startDeviceTokenSync();

    app.listen(3003, () => {
      console.log("Emergency Service Running on Port 3003");
    });
  } catch (error) {
    console.error("Failed to start Emergency Service:", error);
    process.exit(1);
  }
}

void startServer();
