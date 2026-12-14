# Google sign-in and workspace ownership

Authentication answers “Who returned from Google?” Authorization answers “Which records can this session access?” A Google identity can study any public handle. Entering that handle proves nothing about who controls it. Different accounts can independently train against the same profile.

## Enable in a development environment

1. Start with the database and install instructions in README. Without both Google variables, guests can use public views and local training. The server reports enabled=false and rejects new Google sign-ins. Disabling the provider alone does not revoke pre-existing sessions.
2. In Google Cloud choose a development project. In Google Auth Platform set branding, support contact and audience. For external testing add your test Google accounts. Request only the basic OpenID, email and profile scopes used by server/auth.ts. Check publishing, domain and privacy requirements before public use.
3. Create an OAuth client of type Web application. The client ID identifies the app. The secret authenticates its server at the token endpoint. Register the exact authorized redirect URI for your running origin. Vite uses http://localhost:5173/api/auth/callback and the built local server uses http://localhost:3001/api/auth/callback. No JavaScript SDK is required. Keep hostname, port, scheme and path consistent.
4. Copy .env.example to an untracked .env locally. Set APP_ORIGIN to the browser origin without a path or trailing slash, for example http://localhost:5173. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server. Never use a VITE_ prefix, commit the file, paste credentials into chat or place them in a URL. Run pnpm migrate and restart pnpm dev. For a built preview use port 3001 in both places and restart pnpm start.
5. For staging and production use separate clients, secret stores and HTTPS hosts. For example https://training.example.org pairs with https://training.example.org/api/auth/callback. Set NODE_ENV=production. Use a stable public origin behind the proxy. Allow browser access to accounts.google.com and outbound server HTTPS to oauth2.googleapis.com and www.googleapis.com. Localhost is only for a browser reaching the local service.
6. Verify Guest → Continue with Google, consent, the return to settings, preferred handle and timezone, reload, import, export, sign-out and sign-in on another device. Check two accounts with the same handle and try logout everywhere. Test cancellation, denied consent, cookie flags and expired sessions. Use disposable data to verify deletion. No real Google provider exchange was verified during development.

For redirect_uri_mismatch compare the registered string and APP_ORIGIN plus the callback suffix. For a failed return check testing audience, clock skew, outbound access, a missing flow cookie, multiple simultaneous sign-ins and the ten-minute timeout. For a 403 after saving check the Origin header and session rotation. Never log callback query strings, token responses, cookie headers or CSRF values to diagnose failures.

## Trace the exchange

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

src/Account.tsx gets the session summary, sends the x-csrf header and refreshes across tabs. Cross-site request forgery exploits automatic cookie sending. Private writes require both the configured Origin and the session token. The private hook takes the owner only from the session. Filtering by handle alone would be an insecure direct object reference, allowing someone to request another user's notes. See tests/auth.test.ts and e2e/account.spec.ts for signed simulated claims and cross-account checks. tests/browser-server.ts is a loopback-only test entry point. Never publish it.
