import postgres from "postgres";
import { z } from "zod";
export const config = z
  .object({
    DATABASE_URL: z
      .url()
      .regex(/^postgres(ql)?:/)
      .default("postgres://postgres:local@127.0.0.1:5432/intelligence"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    HOST: z.string().min(1).default("127.0.0.1"),
  })
  .parse(process.env);
export const sql = postgres(config.DATABASE_URL, {
  connection: process.env.VITEST ? { search_path: "cf_test" } : {},
  max: 8,
  connect_timeout: 5,
  onnotice: () => {},
});
