# Live notifications: notification-service + app pipeline

## Decision: one notification-service, producers only say "notify X"

Medication-service, emergency-service and user/emergency follower logic keep deciding WHEN and WHY.
They publish one Kafka event (`notification-requested`). notification-service owns everything after that:

    medication-service ─┐
    emergency-service  ─┼─ topic "notifications" ─▶ notification-service ─┬─ MongoDB inbox  (source of truth)
    follower flows     ─┘     key = recipientUserId                       ├─ WebSocket      (badge + list, app open)
                                                                         └─ FCM            (app closed / background)

Why not one pipeline per service: the tab and the badge need ONE inbox and ONE unread count across
medication, emergency and follower notifications. Per service, the app would query and merge three
inboxes and sum three counters, FCM tokens stay copied into every service (already the case), and
every new notification type re-implements storage, sockets and push.

Reliability: the inbox write is idempotent (`unique {recipientUserId, dedupeKey}`), so Kafka
redelivery, BullMQ retries and replays never create duplicates or double pushes.

## Files

    libs/event-contracts/notifications.ts      canonical contract (sync into every service)
    notification-service/src/                  new service
      index.ts  firebase.ts  inbox.ts
      models/Notification.ts  models/DeviceToken.ts
      kafka/consumer.ts                        store -> live -> push
      ws/hub.ts  ws/socketServer.ts            /notifications/ws, auth by first message
      push/fcm.ts                              FCM with dead-token pruning
      routes/notifications.routes.ts           list, unread-count, read, read-all
      middleware/requireAuth.ts
    producers/publishNotification.ts           copy into every producing service
    frontend/src/notifications/*               api, queries, socket hook, component
    frontend/src/app/(tabs)/notifications.tsx  the tab screen

## Wiring (in this order)

### 1. Backend infrastructure

- `npm i express ws kafkajs mongoose firebase-admin` and `npm i -D @types/express @types/ws` in notification-service
  (same tsconfig, Dockerfile and `tsx`/build setup as your other services).
- Add `notifications` to `create-topics.sh` (3 partitions is plenty).
- Add `notifications.ts` to `scripts/sync-contracts.sh` for notification-service and every producer.
- docker-compose:

  notification-service:
  build:
  context: ./services/notification-service
  target: dev
  container_name: notification-service
  secrets: - firebase-key
  ports: - "3005:3005"
  environment: - PORT=3005 - MONGO_URI=mongodb://mongodb:27017/notificationdb - KAFKA_BROKER=kafka:9092 - GOOGLE_APPLICATION_CREDENTIALS=/run/secrets/firebase-key - SERVICE_NAME=notification-service
  volumes: - ./libs/kafka-utils/wait-for-kafka.sh:/wait-for-kafka.sh:ro - ./secrets/firebase-key.json:/run/secrets/firebase-key:ro - ./services/notification-service:/app - /app/node_modules
  stdin_open: true
  tty: true
  command: ["/wait-for-kafka.sh", "kafka", "npm", "run", "dev"]
  depends_on:
  mongodb:
  condition: service_started
  kafka:
  condition: service_started
  kafka-init:
  condition: service_completed_successfully

  Give it the same Firebase credentials as the other services. After editing env or compose:
  `docker compose up -d --force-recreate -V notification-service`.

- nginx, the WebSocket needs the upgrade headers and a long read timeout:

# WebSocket: live notifications pushed to the app -> ws://<host>:8080/api/notifications/ws

    location = /api/notifications/ws {
        set $upstream http://notification-service:3005;
        rewrite ^/api/notifications/ws$ /notifications/ws break;
        proxy_http_version 1.1;
        proxy_set_header Upgrade    $http_upgrade;
        proxy_set_header Connection "upgrade";
        # a proxy_set_header in a location replaces the ones inherited from the server block: repeat them
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;   # a quiet connection is normal (notifications are occasional)
        proxy_send_timeout 3600s;
        proxy_pass $upstream;
    }

    # REST: GET /api/notifications, /unread-count, POST /:id/read, /read-all
    location /api/notifications {
        set $upstream http://notification-service:3005;
        rewrite ^/api/notifications(/.*)?$ /notifications$1 break;
        proxy_pass $upstream;
    }

!!!

### 2. Device tokens

notification-service is now the only sender of phone pushes, so it needs the device tokens.
Feed `models/DeviceToken.ts` from the same mechanism that feeds the copies in medication-service and
emergency-service today, then delete those copies and their `notify.ts`. Until you do, FCM from this
service finds no tokens (the live socket and the inbox still work).

### 3. Producers (each replaces its direct FCM call)

Copy `producers/publishNotification.ts` next to each service's other Kafka code. Set `SERVICE_NAME`.

medication-service `reminders/worker.ts`:

    import { publishNotification } from "../kafka/publishNotification";
    // replaces: const delivered = await notifyUser(...)
    await publishNotification({
      dedupeKey: `med:${medication.id}:${slot}:${dueAt}`, // same job retried = same key
      recipientUserId: medication.userId,
      type: "medication-reminder",
      title,
      message: body,
      data: { medicationId: medication.id, slot },
      priority: "high",
    });
    ...
    return "published to notification-service";  // replaces the delivered/devices return

emergency-service, glucose alerts (one event per recipient: the patient and each active follower):

    await publishNotification({
      dedupeKey: `glucose:${patientId}:${reading.timestamp}:${level}`, // the same reading alerts once
      recipientUserId: recipientId,
      type: "emergency-alert",
      title: `${patientName}: ${level} glucose`,
      message: `${value} mg/dL at ${time}`,
      data: { patientId },
      priority: "high",
    });

emergency-service `registration/followerInvitationService.ts`, `deliverToRegisteredUser`:
replace step 1 (Notification.create) and step 3 (notifyUser) with ONE publish. Keep step 2 (the
once-only status move) and keep the publish BEFORE it, so a failed publish is retried:

    await publishNotification({
      dedupeKey: `invite:${invitationId}`,
      recipientUserId: inviteeUserId,
      type: "follower-invitation",
      title,
      message,
      data: { invitationId, inviterUserId: String(invitation.inviterUserId), inviterName },
    });
    const moved = await FollowerInvitation.updateOne(
      { _id: invitation._id, status: "pending_signup" },
      { $set: { status: "pending_acceptance", inviteeUserId } },
    ); // no push step any more: notification-service already did it, exactly once

Then remove emergency-service's `Notification` model and unique index, `notifyUser`, `DeviceToken`.
Later flows use the same call: accept -> `follower-accepted` to the patient (`dedupeKey: invite-accepted:<id>`),
decline -> `follower-declined`, unfollow -> `follower-left`, remove -> `follower-removed`.

### 4. Frontend

- In your api config, add `notifications` to `API`, pointing at the gateway path `/notifications` (same host as the other services).
- Mount once inside the providers, in `AppShell`: `{user && <NotificationSocket />}`.
- Tab layout `(tabs)/_layout.tsx`:

      const unread = useUnreadCount();
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Notifications",
          tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined,
          // tabBarIcon: ...
        }}
      />

- Needs TanStack Query v5 (`initialPageParam`, `isPending`) and `apiFetch` with the `auth: true` option.
- Check the imports at the top of each file (`@/api/client`, `@/api/config`, `@/api/auth`,
  `@/hooks/useThemeColors`) and the route paths in `destination()` against your project.

## Test it without any producer

Publish one event by hand (the console tool name differs per Kafka image, `kafka-console-producer.sh`
or `kafka-console-producer`):

    docker compose exec -T kafka kafka-console-producer.sh --bootstrap-server kafka:9092 \
      --topic notifications --property parse.key=true --property key.separator='|'
    <paste, one line>
    <uid>|{"kind":"notification-requested","dedupeKey":"test-1","recipientUserId":"<uid>","type":"follower-invitation","title":"New follower invitation","message":"Mona invited you to be their follower.","occurredAt":"2026-12-06T12:00:00Z"}

`<uid>` is the Firebase uid of the signed-in user, which is the Mongo user id. Expected: badge goes 0 -> 1 within a
second with the app open, the row appears on top of the tab. Paste the same line again: nothing happens
(deduplicated). Open the tab and tap the row: badge goes to 0.

## Known limits

- The hub is in memory: fine for ONE notification-service instance. For several, publish the live
  message through Redis pub/sub so each instance can reach its own sockets.
- Push is best effort and runs after the inbox write. If the process dies between the two, the
  notification is in the inbox and on the badge but that one phone push is lost.
- While the app is in the background the socket is closed on purpose; the list and badge catch up
  on return (refetch after every reconnect). FCM covers the phone in the meantime.
- Tapping a push does not yet open the tab: `data.notificationId` and `data.type` are in the push
  payload for the notification-response handler, which is not part of this change.
- Notifications older than 90 days are removed (TTL index on `createdAt`).
