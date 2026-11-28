import nodemailer, { Transporter } from "nodemailer";

const APP_NAME = process.env.APP_NAME ?? "GlucoMind";

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (transporter) return transporter;
  if (!process.env.SMTP_HOST) throw new Error("SMTP_HOST is not set");

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true", // true for port 465
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined, // e.g. Mailpit in development needs no login
    // never let a slow mail server block the Kafka consumer for long
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transporter;
}

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The universal link: opens the app if installed, otherwise the web page sends the user to the store. */
export function inviteLink(token: string): string {
  const base = process.env.INVITE_LINK_BASE;
  if (!base) throw new Error("INVITE_LINK_BASE is not set");
  return `${base}?token=${encodeURIComponent(token)}`;
}

export async function sendInvitationEmail(args: {
  to: string;
  inviteeName: string;
  inviterName: string;
  token: string;
}): Promise<void> {
  const link = inviteLink(args.token);
  const subject = `${args.inviterName} invited you to be their follower on ${APP_NAME}`;

  const text =
    `Hi ${args.inviteeName},\n\n` +
    `${args.inviterName} has invited you to be a follower on ${APP_NAME}, ` +
    `so you can be notified in an emergency.\n\n` +
    `Open this link to get started (install the app first if you don't have it yet):\n${link}\n\n` +
    `Sign up with this email address (${args.to}) and the invitation will be waiting for you.\n` +
    `If you don't know ${args.inviterName}, you can ignore this email.`;

  const html =
    `<p>Hi ${escapeHtml(args.inviteeName)},</p>` +
    `<p><strong>${escapeHtml(args.inviterName)}</strong> has invited you to be a follower on ` +
    `${escapeHtml(APP_NAME)}, so you can be notified in an emergency.</p>` +
    `<p><a href="${escapeHtml(link)}">Open the invitation</a><br>` +
    `<small>Install the app first if you don't have it yet.</small></p>` +
    `<p>Sign up with this email address (${escapeHtml(args.to)}) and the invitation will be waiting for you.</p>` +
    `<p><small>If you don't know ${escapeHtml(args.inviterName)}, you can ignore this email.</small></p>`;

  await getTransporter().sendMail({
    from: process.env.MAIL_FROM ?? `${APP_NAME} <no-reply@localhost>`,
    to: args.to,
    subject,
    text,
    html,
  });
}
