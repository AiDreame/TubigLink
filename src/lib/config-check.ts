// Startup check of the server's settings. In production the app refuses to
// start when a secret is missing or still a placeholder, because each of these
// would otherwise fail open: a guessable NEXTAUTH_SECRET lets anyone forge a
// login (including an admin one), and the encryption keys protect payout
// details and security codes.

const PLACEHOLDERS = [
  "your-secret-key-change-in-production",
  "dev-otp-encryption-key-change-me",
  "dev-payout-encryption-key-change-me",
  "change-me",
  "changeme",
  "secret",
];

const REQUIRED_SECRETS = ["NEXTAUTH_SECRET", "OTP_ENC_KEY", "PAYOUT_ENC_KEY"] as const;

export type ConfigReport = { errors: string[]; warnings: string[] };

function weak(value: string | undefined) {
  if (!value) return "is not set";
  const v = value.trim();
  if (PLACEHOLDERS.includes(v.toLowerCase()) || /change[-_ ]?me|your-secret/i.test(v)) {
    return "is still the example placeholder";
  }
  if (v.length < 32) return "is too short (use at least 32 random characters)";
  return null;
}

export function checkConfig(env: NodeJS.ProcessEnv = process.env): ConfigReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const name of REQUIRED_SECRETS) {
    const problem = weak(env[name]);
    if (problem) errors.push(`${name} ${problem}. Generate one with: openssl rand -base64 32`);
  }

  for (const name of ["NEXTAUTH_URL", "NEXT_PUBLIC_APP_URL"]) {
    const url = env[name];
    if (!url) errors.push(`${name} is not set (use your public https:// address)`);
    else if (!url.startsWith("https://")) warnings.push(`${name} is "${url}"; the live site should use https://`);
  }

  if (!env.PAYMONGO_SECRET_KEY) {
    warnings.push("PAYMONGO_SECRET_KEY is not set: GCash and card payments will not work");
  } else {
    if (env.PAYMONGO_SECRET_KEY.startsWith("sk_test_")) {
      warnings.push("PAYMONGO_SECRET_KEY is a TEST key: no real money will be collected");
    }
    if (!env.PAYMONGO_WEBHOOK_SECRET) {
      warnings.push("PAYMONGO_WEBHOOK_SECRET is not set: online payments will never be marked as paid");
    }
  }

  if (!env.RESEND_API_KEY) {
    warnings.push("RESEND_API_KEY is not set: emails (payout security codes) will not be sent");
  }

  if (!env.FIREBASE_SERVICE_ACCOUNT) {
    warnings.push("FIREBASE_SERVICE_ACCOUNT is not set: no push notifications will be sent to phones");
  }

  if (env.DISCORD_BOT_TOKEN && !env.DISCORD_ADMIN_ROLE_ID) {
    warnings.push("DISCORD_ADMIN_ROLE_ID is not set: Discord admin commands and document approval are disabled");
  }

  return { errors, warnings };
}
