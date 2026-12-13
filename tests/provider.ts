import { SignJWT, generateKeyPair, exportJWK } from "jose";
import * as oidc from "openid-client";
import { google } from "../server/auth.ts";
import { createHash } from "node:crypto";
// Only imported in tests. Intercept token and JWKS calls, keeping real signature validation.
export async function testProvider() {
  const config = google("fixture-client", "fixture-only")!;
  const keys = await generateKeyPair("RS256");
  const jwk = await exportJWK(keys.publicKey);
  const requests = new Map<string, { nonce: string; challenge: string }>();
  config[oidc.customFetch] = async (url, options) => {
    if (String(url).endsWith("/certs"))
      return Response.json({ keys: [{ ...jwk, kid: "test" }] });
    const body = new URLSearchParams(String(options.body));
    const code = body.get("code")!;
    const req = requests.get(code);
    if (
      !req ||
      req.challenge !==
        createHash("sha256")
          .update(body.get("code_verifier") ?? "")
          .digest("base64url")
    )
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    const id_token = await new SignJWT({
      nonce: code === "nonce" ? "wrong" : req.nonce,
      email_verified: code !== "unverified",
      email: "same@example.invalid",
    })
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setIssuer(
        code === "issuer"
          ? "https://invalid.example"
          : "https://accounts.google.com",
      )
      .setAudience(code === "audience" ? "wrong" : "fixture-client")
      .setSubject(code)
      .setIssuedAt()
      .setExpirationTime(code === "expired" ? 1 : "5m")
      .sign(keys.privateKey);
    return Response.json({
      id_token: code === "signature" ? id_token + "bad" : id_token,
      access_token: "fixture",
      token_type: "Bearer",
    });
  };
  function authorize(location: string, code: string) {
    const u = new URL(location);
    requests.set(code, {
      challenge: u.searchParams.get("code_challenge")!,
      nonce: u.searchParams.get("nonce")!,
    });
    return (
      "/api/auth/callback?" +
      new URLSearchParams({ code, state: u.searchParams.get("state")! })
    );
  }
  return { config, authorize };
}
