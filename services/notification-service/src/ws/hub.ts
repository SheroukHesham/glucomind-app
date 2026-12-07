import type { WebSocket } from "ws";

// userId -> that user's open sockets (one per device or tab).
// In-memory on purpose: with ONE notification-service instance this is all you need.
// With several instances, fan the event out through Redis pub/sub so every instance
// can reach the sockets it holds (see README).
const sockets = new Map<string, Set<WebSocket>>();

const OPEN = 1;

export function register(userId: string, ws: WebSocket): void {
  let set = sockets.get(userId);
  if (!set) sockets.set(userId, (set = new Set()));
  set.add(ws);

  ws.once("close", () => {
    set.delete(ws);
    if (set.size === 0) sockets.delete(userId);
  });
}

export type ServerMessage =
  | { type: "ready"; unreadCount: number }
  | { type: "notification"; notification: unknown; unreadCount: number }
  | { type: "unread-count"; unreadCount: number };

/** Sends to every open socket of the user. Returns how many received it. */
export function sendToUser(userId: string, message: ServerMessage): number {
  const set = sockets.get(userId);
  if (!set) return 0;

  const payload = JSON.stringify(message);
  let sent = 0;
  for (const ws of set) {
    if (ws.readyState !== OPEN) continue;
    ws.send(payload);
    sent++;
  }
  return sent;
}

export const connectedUsers = (): number => sockets.size;
