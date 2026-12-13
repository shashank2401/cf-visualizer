import { sql } from "./db.ts";
try {
  await sql.begin(async (tx) => {
    await tx.file(new URL("./schema.sql", import.meta.url).pathname);
  });
} finally {
  await sql.end();
}
