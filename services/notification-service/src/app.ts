import "./firebase";
import http from "node:http";
import express from "express";
import mongoose from "mongoose";
import { startNotificationConsumer } from "./kafka/consumer";
import { createNotificationRouter } from "./routes/notifications.routes";
import { attachSocketServer } from "./ws/socketServer";
import { startDeviceTokenSync } from "./kafka/deviceTokenConsumer";

const PORT = Number(process.env.PORT ?? 3005);

async function main() {
  await mongoose.connect(
    process.env.MONGO_URI ?? "mongodb://notification-db:27017/notifications",
  );

  const app = express();
  app.use(express.json());
  app.get("/health", (_req, res) => void res.json({ ok: true }));
  app.use(createNotificationRouter());

  // REST and the WebSocket share one HTTP server and one port (the socket upgrades on /notifications/ws).
  const server = http.createServer(app);
  attachSocketServer(server);
  server.listen(PORT, () =>
    console.log(`[notification-service] listening on ${PORT}`),
  );

  // Unlike the registration consumers, a dead notification consumer means no notifications at all:
  // let the process crash so Docker restarts it.
  await startNotificationConsumer();
  await startDeviceTokenSync();
}

main().catch((err) => {
  console.error("[notification-service] fatal:", err);
  process.exit(1);
});
