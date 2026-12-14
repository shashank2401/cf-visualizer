import { z } from "zod";

export const githubIssuer = "https://github.com";
export const githubCallback = "/api/auth/github/callback";

export function github(
  id = process.env.GITHUB_CLIENT_ID,
  secret = process.env.GITHUB_CLIENT_SECRET,
  send = fetch,
) {
  if (!id || !secret) return;
  return {
    id,
    async subject(code: string, verifier: string, redirect: string) {
      const signal = AbortSignal.timeout(12000);
      const exchange = await send(githubIssuer + "/login/oauth/access_token", {
        method: "POST",
        signal,
        redirect: "error",
        headers: { Accept: "application/json" },
        body: new URLSearchParams({
          client_id: id,
          client_secret: secret,
          code,
          code_verifier: verifier,
          redirect_uri: redirect,
        }),
      });
      if (!exchange.ok) throw Error("Code exchange failed");
      const { access_token } = z
        .object({
          access_token: z.string().min(1),
          token_type: z.string().regex(/^bearer$/i),
          scope: z.literal(""),
          error: z.never().optional(),
        })
        .parse(await exchange.json());
      const identity = await send("https://api.github.com/user", {
        signal,
        redirect: "error",
        headers: {
          "User-Agent": "CF-Intelligence",
          Accept: "application/vnd.github+json",
          Authorization: "Bearer " + access_token,
        },
      });
      if (!identity.ok) throw Error("Identity unavailable");
      return String(
        z.object({ id: z.int().positive() }).parse(await identity.json()).id,
      );
    },
  };
}
