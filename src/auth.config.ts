/**
 * Edge-safe part of the Auth.js config (no DB, no Node APIs): the middleware uses it
 * to read the JWT session cookie. Providers and the adapter live in src/auth.ts.
 */
import type { NextAuthConfig } from "next-auth";
import { authSecret } from "@/lib/auth";

export const authConfig = {
  // JWT sessions: the middleware can verify them without a database and the password
  // fallback (a Credentials provider) works. The adapter still stores users/accounts.
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 30 },
  secret: authSecret(),
  // Self-hosted behind Easypanel's reverse proxy: trust X-Forwarded-Host so sign-in
  // works without AUTH_URL/AUTH_TRUST_HOST (otherwise Auth.js rejects the host).
  trustHost: true,
  pages: { signIn: "/login", error: "/login" },
  providers: [],
  callbacks: {
    session({ session, token }) {
      if (token.sub && session.user) session.user.id = token.sub;
      return session;
    },
  },
} satisfies NextAuthConfig;
