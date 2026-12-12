/**
 * Auth.js (next-auth v5): Google sign-in (invite-only), the APP_PASSWORD fallback that
 * signs in as the owner, and a development-only test sign-in. See src/lib/auth.ts for
 * the modes. Route: src/app/api/auth/[...nextauth]/route.ts.
 */
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import NextAuth, { type NextAuthConfig } from "next-auth";
import type { Adapter } from "next-auth/adapters";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { authConfig } from "@/auth.config";
import { getDb } from "@/db/client";
import { accounts, sessions, users, verificationTokens } from "@/db/schema";
import { authMode, authSecret, isDevLoginEnabled, safeEqual } from "@/lib/auth";
import { syncTntOnSignIn } from "@/server/tnt/signIn";
import {
  claimOwnerUser,
  ensureOwnerUser,
  findOrCreateUserByEmail,
  markInviteAccepted,
  signInDecision,
} from "@/server/users/service";

/** Where people without an invitation land (public page). */
export const NOT_INVITED_PATH = "/sin-invitacion";
/** Same page when TNT could not confirm an unknown email (fail closed). */
export const TNT_UNAVAILABLE_PATH = "/sin-invitacion?motivo=tnt";

/**
 * Drizzle adapter with two app rules on top:
 * - createUser: an ADMIN_EMAILS person claims the existing owner user (keeps all data).
 * - provider tokens are never stored in `accounts` (see the Google provider's `account`).
 */
function appAdapter(): Adapter {
  const db = getDb();
  const base = DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  });
  return {
    ...base,
    async createUser(data) {
      const claimed = await claimOwnerUser(data, db);
      if (claimed) return { ...claimed, email: claimed.email ?? data.email };
      return base.createUser!(data);
    },
  };
}

const toSessionUser = (row: { id: string; name: string | null; email: string | null; image: string | null }) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  image: row.image,
});

function providers(): NextAuthConfig["providers"] {
  const mode = authMode();
  if (mode === "google") {
    return [
      Google({
        // Sign-in needs only the identity. Tokens for extra scopes (e.g. Google Health)
        // are requested later and stored encrypted in oauth_tokens, never here.
        account: () => ({}),
      }),
    ];
  }
  const list: NextAuthConfig["providers"] = [];
  if (mode === "password") {
    list.push(
      Credentials({
        id: "password",
        name: "Contraseña",
        credentials: { password: { label: "Contraseña", type: "password" } },
        async authorize(credentials) {
          const expected = process.env.APP_PASSWORD ?? "";
          const password = typeof credentials?.password === "string" ? credentials.password : "";
          if (!expected || !safeEqual(password, expected)) return null;
          return toSessionUser(await ensureOwnerUser());
        },
      }),
    );
  }
  if (isDevLoginEnabled()) {
    list.push(
      Credentials({
        id: "dev",
        name: "Usuario de prueba",
        credentials: { email: { label: "Email", type: "email" } },
        async authorize(credentials) {
          const email = typeof credentials?.email === "string" ? credentials.email : "";
          return toSessionUser(await findOrCreateUserByEmail(email));
        },
      }),
    );
  }
  return list;
}

export const { handlers, auth, signIn, signOut } = NextAuth(() => ({
  ...authConfig,
  secret: authSecret(),
  // Lazy (per request): the build never needs DATABASE_URL or the auth env vars.
  adapter: appAdapter(),
  providers: providers(),
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ account, profile, user }) {
      // Credentials providers already decided in authorize().
      if (account?.provider !== "google") return true;
      const email = profile?.email ?? user.email;
      if (!email || profile?.email_verified === false) return NOT_INVITED_PATH;
      // Invites / admins / owner first, then linked users and trainers, then TNT (active member or staff).
      const decision = await signInDecision(email);
      if (decision === "allowed") return true;
      return decision === "unavailable" ? TNT_UNAVAILABLE_PATH : NOT_INVITED_PATH;
    },
  },
  events: {
    async signIn({ user, account }) {
      if (account?.provider === "google" && user.email) await markInviteAccepted(user.email);
      // Member/staff lookup and the trainer role (re-verified at every sign-in). Never blocks.
      if (user.id && (account?.provider === "google" || account?.provider === "dev")) await syncTntOnSignIn(user.id, user.email);
    },
  },
}));

export const isGoogleMode = () => authMode() === "google";
