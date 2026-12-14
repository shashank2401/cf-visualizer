# Learn by tracing one handle

Follow a lookup from the address bar to the database, then back to the charts. Each exercise has a design choice to defend. Use a local development database.

## 1. Reproduce the system

| Concept and purpose | Where to inspect and what to try | Trade-off and interview prompt |
|---|---|---|
| Git branches point to commits. They isolate a release from production. | Run `git status -sb`, `git branch -vv` and `git merge-base --is-ancestor origin/main HEAD`. Inspect `git log --oneline`. | A local commit is recoverable in this checkout but can disappear with the workspace. What does a remote tracking branch record? |
| Docker isolates a service and its dependencies. Compose pins the database major version. | In compose.yaml compare the container port, host loopback mapping, named volume and health check. Run `docker compose ps`. | A volume survives container replacement on one host. Why is it insufficient for disaster recovery? |
| Node runs JavaScript outside the browser. It owns network and database access. | Read package.json and server/start.ts. Follow top-level await, the environment proxy flag and signal handlers. | Native type stripping avoids a server bundle. Why must CI still run tsc? |
| TypeScript checks data shapes before running the code. Zod checks unknown input at runtime. | Follow submission in server/cf.ts through z.infer to Sub. Try removing the optional verdict handling and run pnpm typecheck. | Runtime validation costs CPU. Why can an upstream API still violate a static interface? |

## 2. Follow the HTTP boundary

| Concept and purpose | Code and experiment | Trade-off and interview prompt |
|---|---|---|
| Client and server split presentation from shared state. | src/main.tsx submits a handle. Inspect the Network panel and find the corresponding server/api.ts handler. Vite forwards /api during development. | A backend adds hosting work. Why would a separate scheduler in every browser exceed a shared quota? |
| REST uses HTTP methods and status codes to describe operations. | Run `curl -X POST http://localhost:3001/api/shashank2401/sync` then `curl http://localhost:3001/api/shashank2401/status`. | Async acknowledgment keeps requests short. What does 202 guarantee and when would 409 make sense? |
| Fastify registers handlers and plugins around a request. | Follow app(), the error handler and /health in server/api.ts. tests/database.test.ts uses inject to exercise the router without a TCP port. | Framework plugins reduce boilerplate. Which failures still require a real browser test? |
| Security boundaries limit untrusted input and unintended disclosure. | Locate handle validation, the fixed upstream host, Helmet, inbound limits and parameterized SQL. Check browser storage after saving a problem. | Local storage avoids unauthenticated note writes on the server. Why is possession of a public handle insufficient authorization? |
| React turns state into UI. | Compare controlled filters in src/Dashboard.tsx with local journal state in src/Training.tsx. Change tabs, then use browser Back. | React state resets on unmount. What belongs in a URL, in local storage or in a query cache? |
| TanStack Query tracks asynchronous server data. | Inspect useProfile and useData in src/data.ts. Observe progress polling and compare the version key before and after a refresh. | Polling is simpler than a persistent event stream. What happens if the key omits the handle or filter? |

## 3. Think in transactions

Read server/schema.sql alongside server/sync.ts. Open a SQL shell with `docker compose exec db psql -U postgres intelligence`. Compare the following query with the profile cards.

```sql
SELECT count(*) AS submissions,
       count(*) FILTER (WHERE data->>'verdict'='OK') AS accepted,
       count(DISTINCT problem) FILTER (WHERE data->>'verdict'='OK') AS solved
FROM submissions WHERE handle='shashank2401';
```

| Concept and purpose | Implementation | Trade-off and interview prompt |
|---|---|---|
| PostgreSQL stores related rows durably. Keys define identity and foreign keys prevent orphan records. | Trace profiles → submissions → problems. Try explaining a team submission attributed to two handles. | JSONB retains optional metadata while typed columns enforce relationships. Which tags would you normalize for heavy cross-user searches? |
| A migration makes schemas reproducible. An ORM maps records to program objects. | server/migrate.ts executes the initial schema in one transaction. This project uses tagged SQL through postgres.js instead of an ORM. | Explicit SQL exposes locking and upserts. Why would IF NOT EXISTS fail to upgrade a changed column? |
| Indexes provide ordered lookup paths. | Run EXPLAIN on a query filtering submissions by handle and ordering by sent DESC, id DESC LIMIT 50. Compare with the history index. | Writes must maintain every index. Why does a substring search need a different strategy? |
| Transactions commit a group of changes atomically. | Read persist() and locate the cursor update. Imagine a crash immediately before commit. | Large transactions hold resources longer. Why commit one page at a time? |
| Idempotency makes repeated input safe. | In tests/database.test.ts a pending submission becomes OK under the same primary key. Check ON CONFLICT in persist(). | Ignoring duplicates would keep stale verdicts. What fields may legitimately change on replay? |
| Concurrency creates races when requests interleave. | Follow two simultaneous POSTs in the integration test. enqueue() serializes capacity checks with an advisory lock. runJob() claims a queued row under a row lock. | A global admission lock simplifies counting but limits throughput. Why does a unique key alone fail to enforce the queue cap? |

## 4. Reason about time, failure and cost

| Concept and purpose | Code and experiment | Trade-off and interview prompt |
|---|---|---|
| Promises represent future results while the event loop handles other I/O. | Follow the tail promise in client() in server/cf.ts. Watch how a rejected request releases the next task. | Sequential I/O reduces throughput. Why can Promise.all still be safe for two local reads? |
| Rate limiting spaces calls. Retries handle temporary failures. | Examine the scheduler test in tests/core.test.ts. Contrast request start spacing with inbound per-IP limits in server/api.ts. | Backoff adds latency. Why add jitter and avoid retrying invalid handles? |
| Caching with a time to live avoids repeated downloads. | Compare the 15-minute profile threshold, daily catalog and browser query freshness. Inspect updated and reconciled. | Users may see stale data. Why distinguish last success from last attempt? |
| Pagination divides a large history into bounded reads. | Trace pages() from offsets 1 to 451. In the moving-head test insert a new row during iteration. | Overlap repeats work. When would cursor pagination be safer than offsets? |
| Background jobs survive a browser disconnect. | Follow queued, syncing, failed and complete through server/start.ts and server/sync.ts. Locate recover(). | A single worker simplifies quota management. What would a second replica do to recovery? |
| Recommendation algorithms rank eligible items. | Work through one failed and one solved problem in recommend(). Check [the formulas](ALGORITHMS.md) and change one difficulty in a test. | Transparent heuristics are easy to debug. How would you evaluate recommendations without confusing self-selection with training effects? |
| Testing checks behavior at different boundaries. | Run pnpm test for pure functions and real SQL. Run pnpm e2e for browser flows in e2e/workflows.spec.ts. | Mocking makes failures reproducible. Which upstream schema changes would only live verification reveal? |
| CI executes checks on repository events. Deployment releases a build. | Read .github/workflows/ci.yml in order. Compare the Postgres service with local Compose. | CI intentionally ends after tests. Why should deployment use a separate protected environment? |
| Deployment and scaling require shared state. | Trace static file serving, worker lifetime and shutdown. Read server/peers.ts and estimate work at 20 large histories. | Measure CPU and database plans before adding services. Which cache key, job lease and global upstream limiter would make two replicas safe? |

A useful final exercise is to explain why a rejudged verdict can change the solved count without changing the submission count, then point to the test, primary key, worker and UI query key that make the change visible.

## Iteration 2 labs

Each exercise uses synthetic data or a disposable test schema. Read [authentication](AUTHENTICATION.md) for the protocol vocabulary and [algorithms](ALGORITHMS.md) for the equations.

| Question and concept | Trace or experiment | Alternative and failure mode |
|---|---|---|
| Why do identity and ownership require different checks? | In server/auth.ts follow google(), auth(), session() and owner(). In tests/auth.test.ts compare two subjects sharing an email and public handle. | A Google token as a long-lived browser credential complicates revocation. A handle-only lookup leaks private records. Explain why HttpOnly alone cannot prevent CSRF. |
| Why use both locking and versioning? | In server/auth.ts follow PUT from account FOR UPDATE to the version check. Imagine two clients both sending version 3. The second sees version 4 and receives 409. | Last-write-wins is cheaper but can erase a journal edit. Locking only an absent workspace row cannot serialize its creation. How would per-note rows change conflicts? |
| What makes import repeatable? | server/workspace.ts validates the whole document. mergeGuest unions session UUIDs and gives stored notes precedence. Try importing twice using current versions. | Blind concatenation duplicates assignments. Generated IDs must remain stable. Why is semantic idempotency different from an unchanged version counter? |
| Why stage a refresh? | Read server/sync.ts persist() and runJob(). In tests/interrupt.ts locate the kill point. Compare the committed cursor with the interrupted write in tests/database.test.ts. | Holding one long database transaction open over network requests consumes connections. Publishing every refresh page can expose inconsistent verdicts after an outage. What can a reader observe across two SQL statements? |
| What happens when upstream slows down? | Follow client() in server/cf.ts through the shared promise chain. Change Retry-After in the fake-clock test and inspect the next start time. | Independent retry loops can synchronize into bursts. A process-local limiter loses state on restart. How would you enforce one budget across replicas? |
| Why use date labels for streaks? | Walk through calendar() and shift() in src/calendar.ts. Change a sample near midnight, then run the DST tests in tests/core.test.ts. | Dividing elapsed seconds by 86,400 fails around DST. Grouping after filtering loses earlier failures. When is an actual 24-hour interval desirable for reviews? |
| How does React separate public cache from private state? | Follow IdentityProvider in src/Account.tsx and WorkspaceView in src/Training.tsx. Change accounts in e2e/account.spec.ts. Watch the provider key and stale request cleanup. | Public queries can share a handle key. Caching notes by handle alone risks disclosure after logout. What should happen on browser Back or an expired session? |
| Why shrink an estimate? | Reproduce the four-attempt example with analyze() in server/analytics.ts. Add another tag to every problem. Watch effective weight drop below three. | Raw solve rates overreward easy selections. Shrinkage dampens small samples but does not remove self-selection. What evidence would justify changing the prior? |
| Why select one assignment at a time? | In recommend() change the time budget and used-tag set. Follow the role and target through one pass. Inspect feedback construction in Training.tsx. | A single sorted list cannot react to earlier selections. Greedy ranking can miss the best whole set. How would you evaluate learning while controlling for easier assignments? |
| Which checks belong in CI? | Trace the PostgreSQL service in .github/workflows/ci.yml, the test provider in tests/provider.ts and the browser entry in tests/browser-server.ts. Verify that server/start.ts imports neither fixture. | Simulated keys exercise cryptography without a live secret but cannot reveal a misregistered redirect. What must a staging test establish before release? |
