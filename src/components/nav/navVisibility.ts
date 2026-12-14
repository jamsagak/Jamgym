/**
 * Screens without the tab bar (and without the floating coach button): login, the access
 * screens (no invitation, membership not current, linking — a mandatory gate for TNT
 * members who have not linked yet) and the full-screen flows (onboarding, guided
 * training, routine editors, access QR, Wrapped stories).
 */
export function hidesBottomNav(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/sin-invitacion" ||
    pathname === "/membresia-no-vigente" ||
    pathname === "/vincular" ||
    pathname.startsWith("/onboarding") ||
    pathname === "/entrenar" ||
    pathname.startsWith("/entrenar/") ||
    pathname.startsWith("/rutina/editar") ||
    /^\/rutina\/guardadas\/[^/]+\/editar/.test(pathname) ||
    pathname.startsWith("/acceso") ||
    pathname === "/wrapped" ||
    /^\/entrenador\/(plantillas\/[^/]+|socios\/[^/]+\/rutina)/.test(pathname)
  );
}
