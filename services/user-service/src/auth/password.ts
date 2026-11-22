import bcrypt from "bcrypt";

const SALT_ROUNDS = 12;

export async function hashPassword(plainPassword: string): Promise<string> {
  return await bcrypt.hash(plainPassword, SALT_ROUNDS);
}

export async function verifyPassword(
  plainPassword: string,
  hashedPassword: string,
): Promise<boolean> {
  return await bcrypt.compare(plainPassword, hashedPassword);
}

interface NormalizeOptions {
  removeDots?: boolean;
  removePlusTags?: boolean;
}

const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);
const PLUS_TAG_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
]);

export function normalizeEmail(
  rawEmail: string,
  options: NormalizeOptions = { removeDots: true, removePlusTags: true },
): string {
  const cleaned = rawEmail.trim().toLowerCase();
  const atIndex = cleaned.lastIndexOf("@");

  if (atIndex === -1) {
    throw new Error('Invalid email address: missing "@" symbol');
  }

  let local = cleaned.slice(0, atIndex);
  let domain = cleaned.slice(atIndex + 1);

  // Unify legacy Google domains
  if (domain === "googlemail.com") {
    domain = "gmail.com";
  }

  // Strip "+alias" tags for providers that support subaddressing
  if (options.removePlusTags && PLUS_TAG_DOMAINS.has(domain)) {
    const plusIndex = local.indexOf("+");
    if (plusIndex !== -1) {
      local = local.slice(0, plusIndex);
    }
  }

  // Remove dots from local part for Gmail
  if (options.removeDots && GMAIL_DOMAINS.has(domain)) {
    local = local.replace(/\./g, "");
  }

  return `${local}@${domain}`;
}
export function checkPassword(password: string) {}
