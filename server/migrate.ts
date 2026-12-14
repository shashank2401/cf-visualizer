import { sql } from "./db.ts";
try {
  await sql.begin(async (tx) => {
    await tx.file(new URL("./schema.sql", import.meta.url).pathname);
    await tx.file(new URL("./002-private.sql", import.meta.url).pathname);
    await tx.file(new URL("./003-sync.sql", import.meta.url).pathname);
    await tx.file(new URL("./004-reliability.sql", import.meta.url).pathname);
    await tx.file(
      new URL("./005-reliability-perf.sql", import.meta.url).pathname,
    );
    await tx.file(new URL("./006-hardening.sql", import.meta.url).pathname);
    await tx.file(new URL("./007-sync-retry.sql", import.meta.url).pathname);
    await tx.file(new URL("./008-training-identity.sql", import.meta.url).pathname);
  });
} finally {
  await sql.end();
}
