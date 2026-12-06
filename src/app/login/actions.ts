"use server";

import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { authMode, isDevLoginEnabled, safeNextPath } from "@/lib/auth";

export interface LoginState {
  error: string | null;
}

/** "Continuar con Google": starts the OAuth flow (redirects). */
export async function googleLogin(formData: FormData): Promise<void> {
  await signIn("google", { redirectTo: safeNextPath(String(formData.get("next") ?? "/")) });
}

/** Password fallback (only when Google is not configured): signs in as the owner user. */
export async function passwordLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (authMode() !== "password") return { error: "El acceso con contraseña no está activado." };
  try {
    await signIn("password", {
      password: String(formData.get("password") ?? ""),
      redirectTo: safeNextPath(String(formData.get("next") ?? "/")),
    });
  } catch (error) {
    // signIn redirects by throwing; only Auth.js errors mean a failed login.
    if (error instanceof AuthError) return { error: "Contraseña incorrecta." };
    throw error;
  }
  return { error: null };
}

/** Local development only: sign in as any email to try the app as another user. */
export async function devLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!isDevLoginEnabled()) return { error: "Solo disponible en desarrollo." };
  try {
    await signIn("dev", { email: String(formData.get("email") ?? ""), redirectTo: "/" });
  } catch (error) {
    if (error instanceof AuthError) return { error: "Escribe un email válido." };
    throw error;
  }
  return { error: null };
}

export async function logout(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
