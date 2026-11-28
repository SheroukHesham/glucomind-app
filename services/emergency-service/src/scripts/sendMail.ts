import { sendInvitationEmail } from "../registration/inviteEmail";

sendInvitationEmail({
  to: "mona@example.com",
  inviteeName: "Mona",
  inviterName: "Sherouk",
  token: "test123",
})
  .then(() => console.log("sent"))
  .catch((e) => {
    console.error("failed:", e);
    process.exit(1);
  });
