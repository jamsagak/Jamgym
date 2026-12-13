/**
 * Auth.js (next-auth v5): Google sign-in (invite-only), "Entrar con mi correo" for TNT
 * members (a one-time code TNT emails; src/server/auth/emailLogin.ts), the APP_PASSWORD
 * fallback that signs in as the owner, and a development-only test sign-in. See
 * src/lib/auth.ts for the modes. Route: src/app/api/auth/[...nextauth]/route.ts.
 */
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import NextAuth, { CredentialsSignin, type NextAuthConfig } from "next-auth";
import type { Adapter } from "next-auth/adapters";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { authConfig } from "@/auth.config";
import { getDb } from "@/db/client";
import { accounts, sessions, users, verificationTokens } from "@/db/schema";
import { authMode, authSecret, isDevLoginEnabled, safeEqual } from "@/lib/auth";
import { completeEmailLogin, EmailLoginRefusedError } from "@/server/auth/emailLogin";
import { allowPasswordAttempt } from "@/server/auth/passwordLogin";
import { clientIpFromHeaders } from "@/server/trainer/requestMeta";
import { syncTntOnSignIn } from "@/server/tnt/signIn";
import {
  claimOwnerUser,
  ensureOwnerUser,
  findOrCreateUserByEmail,
  getUserByEmail,
  markInviteAccepted,
  signInDecision,
} from "@/server/users/service";

/** Where people without an invitation land (public page). */
export const NOT_INVITED_PATH = "/sin-invitacion";
/** Same page when TNT could not confirm an unknown email (fail closed). */
export const TNT_UNAVAILABLE_PATH = "/sin-invitacion?motivo=tnt";

/** Provider id of "Entrar con mi correo" (TNT emails a one-time code). */
export const EMAIL_CODE_PROVIDER = "email-code";
/** CredentialsSignin code when the account is linked to a different TNT member (neutral message on /login). */
export const EMAIL_CODE_REFUSED = "refused";

class EmailCodeRefused extends CredentialsSignin {
  code = EMAIL_CODE_REFUSED;
}

/** CredentialsSignin code when the password fallback was tried too often (message on /login). */
export const PASSWORD_RATE_LIMITED = "rate_limited";

class PasswordRateLimited extends CredentialsSignin {
  code = PASSWORD_RATE_LIMITED;
}

/** Providers whose sign-in runs the TNT sync (identity cache, trainer role). */
const TNT_SYNC_PROVIDERS = new Set(["google", "dev", EMAIL_CODE_PROVIDER]);

/**
 * Drizzle adapter with app rules on top:
 * - createUser: an ADMIN_EMAILS person claims the existing owner user (keeps all data).
 * - getUserByEmail matches case-insensitively, so Google after "Entrar con mi correo"
 *   (same verified email, any casing) lands on the same account instead of a new one.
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
    async getUserByEmail(email) {
      const row = await getUserByEmail(email, db);
      return row ? { ...row, email: row.email ?? email } : null;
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
        // A member who first entered with their email and a code, and later uses Google
        // with the same (Google-verified: see the signIn callback) email, keeps that account.
        allowDangerousEmailAccountLinking: true,
      }),
      Credentials({
        id: EMAIL_CODE_PROVIDER,
        name: "Correo y código",
        // Only the opaque pre-login id and the server-side one-time proof: never an email
        // or a member id from the client (src/server/auth/emailLogin.ts).
        credentials: { challengeId: {}, proof: {} },
        async authorize(credentials) {
          try {
            const user = await completeEmailLogin({ challengeId: credentials?.challengeId, proof: credentials?.proof });
            return user ? toSessionUser(user) : null;
          } catch (error) {
            if (error instanceof EmailLoginRefusedError) throw new EmailCodeRefused();
            console.warn("[auth] email sign-in failed:", error instanceof Error ? error.name : "error");
            return null;
          }
        },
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
        async authorize(credentials, request) {
          // Every attempt counts, before the password is even compared (per IP and overall).
          if (!(await allowPasswordAttempt(clientIpFromHeaders(request.headers)))) throw new PasswordRateLimited();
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
      const provider = account?.provider ?? "";
      if ((provider === "google" || provider === EMAIL_CODE_PROVIDER) && user.email) await markInviteAccepted(user.email);
      // Member/staff lookup and the trainer role (re-verified at every sign-in). Never blocks.
      if (user.id && TNT_SYNC_PROVIDERS.has(provider)) await syncTntOnSignIn(user.id, user.email);
    },
  },
}));

export const isGoogleMode = () => authMode() === "google";
