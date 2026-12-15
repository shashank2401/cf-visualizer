import { isIP } from "node:net";
import postgres from "postgres";
import { z } from "zod";
import { parseV2WritesFlag } from "./workspace.ts";
export type TrustProxy =
  boolean | string[] | ((address: string, hop: number) => boolean);
const proxyKeywords = new Set(["loopback", "linklocal", "uniquelocal"]);
export function parseTrustProxy(raw?: string): TrustProxy {
  const value = (raw ?? "").trim();
  if (!value || value.toLowerCase() === "false" || value === "0") return false;
  if (value.toLowerCase() === "true")
    throw Error(
      "Invalid TRUST_PROXY: specify false, a hop count, or explicit proxy IPs/CIDRs.",
    );
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops >= 1 && hops <= 10)
      return (_address: string, hop: number) => hop < hops;
    throw Error("Invalid TRUST_PROXY hop count.");
  }
  const items = value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!items.length) return false;
  for (const item of items) {
    if (proxyKeywords.has(item)) continue;
    const [addr, mask, extra] = item.split("/");
    const ipType = isIP(addr);
    if (extra !== undefined || !ipType)
      throw Error("Invalid TRUST_PROXY entry: " + item);
    if (mask !== undefined) {
      if (!/^\d+$/.test(mask)) throw Error("Invalid TRUST_PROXY CIDR: " + item);
      const bits = Number(mask);
      const maxBits = ipType === 4 ? 32 : 128;
      if (bits < 0 || bits > maxBits)
        throw Error("Invalid TRUST_PROXY CIDR: " + item);
    }
  }
  return items;
}
export class UserError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}
export const config = z
  .object({
    DATABASE_URL: z
      .url()
      .regex(/^postgres(ql)?:/)
      .default("postgres://postgres:local@127.0.0.1:5432/intelligence"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    HOST: z.string().min(1).default("127.0.0.1"),
    TRUST_PROXY: z
      .string()
      .optional()
      .transform((v) => parseTrustProxy(v)),
    WORKSPACE_V2_WRITES: z
      .string()
      .optional()
      .transform((v) => parseV2WritesFlag(v)),
  })
  .parse(process.env);
const production = process.env.NODE_ENV === "production";
if (production && !process.env.DATABASE_URL)
  throw Error("DATABASE_URL required");
const database = new URL(config.DATABASE_URL);
if (production) {
  // Never let libpq query options downgrade certificate verification.
  database.search = "";
}
const options = {
  ...(production ? { ssl: { rejectUnauthorized: true } } : {}),
  connection: process.env.VITEST ? { search_path: "cf_test" } : {},
  connect_timeout: 12,
  onnotice: () => {},
};
export const sql = postgres(database.href, {
  ...options,
  max: 3,
  idle_timeout: 20,
});

// The fourth connection belongs only to the current drain. Never reconnect
// under an old owner's identity or return its advisory lock to the API pool.
export function workerSession(lost: () => void) {
  const db = postgres(database.href, {
    ...options,
    connection: {
      ...options.connection,
      application_name: "cfi-worker-" + process.pid,
    },
    max: 1,
    max_lifetime: null,
    onclose() {
      void db.end({ timeout: 1 });
      lost();
    },
  });
  return db;
}
