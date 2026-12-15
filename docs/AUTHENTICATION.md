# Optional sign-in and workspace ownership

Authentication answers “Who returned from the provider?” Authorization answers “Which records can this session access?” A signed-in user can study any public handle. Entering that handle proves nothing about who controls it. Different accounts can independently train against the same profile.

## Training identity

The session exposes `trainingHandle` and `trainingVersion` separately from the
optional preferred profile. Only an explicit confirmation updates the account.
The session identifies the owner for discovery, selection, import and document
access. Private writes require a matching Origin and CSRF token. The client
also sends its session token for CSRF checks on private reads so a different
cookie cannot load another account's document into a stale tab.

The current client always sends `x-training-version` for workspace reads and
writes. For compatibility, clients omitting this header can access their own
per-handle workspaces before first confirmation. After confirmation even those
clients are restricted to the selected handle. Only versioned clients detect
a switch away and back. Export still includes all owned documents plus the
confirmed handle. Account deletion leaves browser guest data intact.

Local navigation warns about pending edits. Account actions check for edits
before sending a request. A change broadcast from another tab invalidates the
old session immediately and clears in-memory drafts. Save before switching
accounts or handles elsewhere. Tabs recheck the session on focus. Guest data
is visible to other users of that browser.

## Google setup

1. Start with the database and install instructions in README. Without both Google variables, Google is disabled. Without either complete provider pair the app runs in guest mode. Disabling the provider alone does not revoke pre-existing sessions.
2. In Google Cloud choose a development project. In Google Auth Platform set branding, support contact and audience. For external testing add your test Google accounts. Request only the basic OpenID, email and profile scopes used by server/auth.ts. Check publishing, domain and privacy requirements before public use.
3. Create an OAuth client of type Web application. The client ID identifies the app. The secret authenticates its server at the token endpoint. Register the exact authorized redirect URI for your running origin. Vite uses http://localhost:5173/api/auth/callback and the built local server uses http://localhost:3001/api/auth/callback. No JavaScript SDK is required. Keep hostname, port, scheme and path consistent.
4. Copy .env.example to an untracked .env locally. Set APP_ORIGIN to the browser origin without a path or trailing slash, for example http://localhost:5173. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server. Never use a VITE_ prefix, commit the file, paste credentials into chat or place them in a URL. Run pnpm migrate and restart pnpm dev. For a built preview use port 3001 in both places and restart pnpm start.
5. For staging and production use separate clients, secret stores and HTTPS hosts. For example https://training.example.org pairs with https://training.example.org/api/auth/callback. Set NODE_ENV=production. Use a stable public origin behind the proxy. Allow browser access to accounts.google.com and outbound server HTTPS to oauth2.googleapis.com and www.googleapis.com. Localhost is only for a browser reaching the local service.
6. Verify Guest → Continue with Google, consent, the return to settings, preferred handle and timezone, reload, import, export, sign-out and sign-in on another device. Check two accounts with the same handle and try logout everywhere. Test cancellation, denied consent, cookie flags and expired sessions. Use disposable data to verify deletion. No real Google provider exchange was verified during development.

For redirect_uri_mismatch compare the registered string and APP_ORIGIN plus the callback suffix. For a failed return check testing audience, clock skew, outbound access, a missing flow cookie, multiple simultaneous sign-ins and the ten-minute timeout. For a 403 after saving check the Origin header and session rotation. Never log callback query strings, token responses, cookie headers or CSRF values to diagnose failures.

## Trace the Google exchange

OAuth 2.0 lets an application obtain delegated access. OpenID Connect adds a signed ID token for login. An access token would authorize calls to a provider API. This app needs the identity only and discards provider tokens.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Fastify
  participant D as PostgreSQL
  participant G as Google
  B->>A: GET /api/auth/google
  A->>D: Save one-time flow with verifier
  A-->>B: HttpOnly cookie and redirect
  B->>G: Consent with state, nonce and challenge
  G-->>B: Redirect with short-lived code and state
  B->>A: GET /api/auth/callback with flow cookie
  A->>D: Consume unexpired flow
  A->>G: Exchange code and verifier, verify with public keys
  A->>D: Resolve issuer and subject, rotate session
  A-->>B: New session cookie and settings redirect
```

In server/auth.ts, google() pins provider endpoints. auth() generates independent random values. State binds the redirect to the original request. PKCE sends a SHA-256 challenge so an intercepted code cannot be exchanged without the stored verifier. Nonce binds the ID token to this login. The callback consumes the flow once. openid-client validates the exchange including signature, expiry, issuer, audience and nonce. Application checks include verified email, subject and authorized party when present.

The provider identity is (issuer, subject). A transaction serializes initial creation. Matching by email risks attaching a returning user to another account. There is no automatic linking across providers. Any future linking should require a fresh authenticated session and proof of both identities.

The browser receives a random credential in an HttpOnly SameSite=Lax cookie, host-only with Path=/ and Secure plus a __Host- prefix on HTTPS. Sign-in rotates the credential to prevent session fixation, where someone chooses a known identifier before the victim signs in. PostgreSQL stores its SHA-256 digest and a separate CSRF value. session() enforces absolute 14-day expiry. Ending one session or revoking all removes server records. Google itself may remain signed in.

src/Account.tsx gets the session summary (including `workspaceSchema: { readerVersion, writerVersion }`), sends the `x-csrf` and `x-training-version` headers, and refreshes across tabs. Cross-site request forgery exploits automatic cookie sending. Private writes require both the configured Origin and the session token, and fence stale selection versions, stale optimistic versions, and older V1 writers attempting to overwrite V2 documents with HTTP `409`. The private hook takes the owner only from the session. Filtering by handle alone would be an insecure direct object reference, allowing someone to request another user's notes. See tests/auth.test.ts, tests/workspace-compat.test.ts, and e2e/account.spec.ts for signed simulated claims, V1/V2 fencing, and cross-account checks. tests/browser-server.ts is a loopback-only test entry point. Never publish it.

## GitHub OAuth on the free subdomain

Prefer GitHub for this release. Use [OAuth Apps](https://github.com/settings/developers), not a repository
integration. Choose New OAuth App, enter name and homepage (the exact HTTPS APP_ORIGIN), set
`APP_ORIGIN/api/auth/github/callback` as the callback with APP_ORIGIN substituted, leave device
flow off and register. Generate a secret, set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET on the
server and restart. Register a separate development app for
`http://localhost:5173/api/auth/github/callback`. See [the launch steps](operations/LAUNCH_CHECKLIST.md).

GET /api/auth/github stores a one-use flow with a provider-specific digest, random state and PKCE
verifier. The callback consumes the flow before checking state, code and denial. server/github.ts
exchanges the code, secret and verifier at GitHub's fixed token URL then calls authenticated
GET https://api.github.com/user. Both requests reject redirects and share a 12-second timeout.
The app requests an empty scope, rejects tokens with additional scopes and uses only the positive
numeric user ID as a decimal subject under https://github.com. Tokens are discarded. GitHub
does not use Google's ID token validation path. Both use finishLogin() and the same private routes.
A different provider means a separate workspace even with matching emails. Removing provider
credentials disables new logins. Revoke existing sessions separately.

GitHub's [web flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)
and [PKCE feature definition](https://github.com/github/docs/blob/651167213261267bbf4c66af2c9833ceacd86a67/data/features/pkce_support.yml)
support S256 on GitHub.com. Signed Google fixtures and mocked GitHub token/user responses exercise
the real backend. The operator confirmed a successful GitHub round trip on
https://cf-intelligence.onrender.com using the callback path above. Live Google login remains unverified.

## Google eligibility on a shared hostname

Basic openid, email and profile sign-in needs no paid authentication middleware. These identity-only
scopes generally avoid sensitive-scope review. Testing mode normally restricts access to named test
users (commonly up to 100) and can impose short grant lifetimes. Google has identity-only exceptions.
Check the actual Audience screen before relying on a test-user or expiry rule. For public access
review External → In production, support and contact details, HTTPS homepage and /privacy,
authorized domains, redirects and any branding or logo review. Branding verification may require
proof via Search Console. A provider hostname gives HTTPS but does not confer control of the
provider's parent domain. Never claim it. Check whether the assigned host is accepted and can be
verified if required. Without confirmation keep Google disabled and use GitHub or guests.

Google documentation was inaccessible during preparation. Recheck [brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification),
[production readiness](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance)
and [web redirects](https://developers.google.com/identity/protocols/oauth2/web-server#uri-validation)
in the console. Public Google login on this domain is conditional, not a verified requirement to buy a domain.
