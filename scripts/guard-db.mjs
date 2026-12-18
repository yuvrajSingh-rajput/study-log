/**
 * Prevents dev/destructive Prisma commands (`migrate dev`, `migrate reset`,
 * `db push`) from ever running against the production database.
 */

const BUILTIN_PROD_HOSTS = ["ep-lucky-lake-aw15z795"];

function extractHost(connectionString) {
  if (!connectionString) return "";
  try {
    return new URL(connectionString).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Checks whether target database env vars point at production.
 * @param {Record<string, string | undefined>} [env]
 */
export function checkDatabaseGuard(env = process.env) {
  if (env.VERCEL_ENV === "production") {
    return {
      ok: false,
      reason: "VERCEL_ENV is production. Use `prisma migrate deploy` only.",
    };
  }
  if (env.STUDYLOG_ENV === "production") {
    return {
      ok: false,
      reason: "STUDYLOG_ENV is production. Use `prisma migrate deploy` only.",
    };
  }

  const configuredProdHosts = (env.PRODUCTION_DB_HOST ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const blockedHosts = [...new Set([...BUILTIN_PROD_HOSTS, ...configuredProdHosts])];

  const dbHost = extractHost(env.DATABASE_URL);
  const directHost = extractHost(env.DIRECT_URL);

  for (const host of [dbHost, directHost]) {
    if (!host) continue;
    const matched = blockedHosts.find((blocked) => host.includes(blocked));
    if (matched) {
      return {
        ok: false,
        reason: `Database host "${host}" matches production guard ("${matched}"). Only \`prisma migrate deploy\` may target production.`,
      };
    }
  }

  if (env.PRODUCTION_DATABASE_URL) {
    if (
      env.DATABASE_URL === env.PRODUCTION_DATABASE_URL ||
      env.DIRECT_URL === env.PRODUCTION_DATABASE_URL
    ) {
      return {
        ok: false,
        reason: "DATABASE_URL/DIRECT_URL matches PRODUCTION_DATABASE_URL.",
      };
    }
  }

  return { ok: true, dbHost, directHost };
}

const isCli =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith("guard-db.mjs");

if (isCli) {
  const result = checkDatabaseGuard();
  if (!result.ok) {
    console.error(`\n[DB GUARD] ABORTED: ${result.reason}\n`);
    process.exit(1);
  }
  console.log(`[DB GUARD] OK (target host: ${result.dbHost || "unset"})`);
}
