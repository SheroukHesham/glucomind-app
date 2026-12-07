import type { Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { getAuth } from "firebase-admin/auth";
import { unreadCount } from "../inbox";
import { register, type ServerMessage } from "./hub";

export const WS_PATH = "/notifications/ws";

// Close codes (4000-4999 is the application range). The app reconnects on all of them;
// 4402 means "get a fresh token first", exactly like the cgm socket.
export const CLOSE_UNAUTHORIZED = 4401;
export const CLOSE_TOKEN_EXPIRED = 4402;

const AUTH_TIMEOUT_MS = 5_000;
const HEARTBEAT_MS = 30_000;
const OPEN = 1;

const send = (ws: WebSocket, message: ServerMessage) => {
  if (ws.readyState === OPEN) ws.send(JSON.stringify(message));
};

/**
 * Protocol
 *   client -> { "type": "auth", "token": "<Firebase ID token>" }     (first message, within 5 s)
 *   server -> { "type": "ready", "unreadCount": 3 }                   (authenticated)
 *   server -> { "type": "notification", "notification": {...}, "unreadCount": 4 }
 *   server -> { "type": "unread-count", "unreadCount": 0 }            (read on another device)
 *
 * The token travels in a message, not the URL, because URLs end up in proxy and access logs.
 * The server closes with 4402 when the token expires, so a long session renews itself by
 * reconnecting with a fresh token.
 */
export function attachSocketServer(server: Server): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: WS_PATH,
    maxPayload: 4 * 1024,
  });
  const alive = new WeakSet<WebSocket>();

  wss.on("connection", (ws: WebSocket) => {
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("error", (err: Error) =>
      console.error("[ws] socket error:", err.message),
    );

    let authenticating = false;
    let authenticated = false;
    let expiryTimer: NodeJS.Timeout | undefined;

    const authTimer = setTimeout(() => {
      if (!authenticated) ws.close(CLOSE_UNAUTHORIZED, "auth timeout");
    }, AUTH_TIMEOUT_MS);

    ws.on("close", () => {
      clearTimeout(authTimer);
      clearTimeout(expiryTimer);
    });

    ws.on("message", async (raw: { toString(): string }) => {
      if (authenticated || authenticating) return; // nothing is expected after the first message
      authenticating = true;

      let token: unknown;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: unknown;
          token?: unknown;
        };
        token = msg.type === "auth" ? msg.token : undefined;
      } catch {
        /* falls through to the rejection below */
      }
      if (typeof token !== "string" || token === "") {
        ws.close(CLOSE_UNAUTHORIZED, "auth required");
        return;
      }

      try {
        const decoded = await getAuth().verifyIdToken(token);
        if (ws.readyState !== OPEN) return; // the client left while we were verifying

        const msUntilExpiry = decoded.exp * 1000 - Date.now();
        if (msUntilExpiry <= 0) {
          ws.close(CLOSE_TOKEN_EXPIRED, "token expired");
          return;
        }

        authenticated = true;
        clearTimeout(authTimer);
        expiryTimer = setTimeout(
          () => ws.close(CLOSE_TOKEN_EXPIRED, "token expired"),
          msUntilExpiry,
        );

        register(decoded.uid, ws);
        send(ws, {
          type: "ready",
          unreadCount: await unreadCount(decoded.uid),
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        ws.close(
          code === "auth/id-token-expired"
            ? CLOSE_TOKEN_EXPIRED
            : CLOSE_UNAUTHORIZED,
          "invalid token",
        );
      }
    });
  });

  // Phones drop off networks without saying goodbye. Ping everyone; whoever did not answer
  // the previous ping is gone.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();
  wss.on("close", () => clearInterval(heartbeat));

  return wss;
}
