import Link from "next/link";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Avatar } from "@/components/social/Avatar";
import { NotificationBell } from "@/components/social/NotificationBell";
import { shortDisplayName } from "@/domain/displayName";
import { getProfile } from "@/server/athlete/service";
import { countUnreadNotifications } from "@/server/social/notifications";
import { requireUser } from "@/server/users/currentUser";

/**
 * Starts TabTopBar's two reads (profile name, unread count) at the top of a page that does
 * not pass them in, so they run alongside the page's own queries instead of after them.
 * Both reads are memoised per request, so TabTopBar then awaits these same promises.
 */
export function preloadTabTopBar(userId: string): void {
  // Errors surface where TabTopBar awaits the same promises.
  void getProfile(userId).catch(() => undefined);
  void countUnreadNotifications(userId).catch(() => undefined);
}

/**
 * Top row of the five bottom-nav tabs: the compact logo, then the account chip (avatar and
 * short name, linking to /perfil) and the notification bell.
 *
 * It loads its own data. The user is memoised per request (resolveCurrentUser), so only the
 * profile name and the unread count cost a query; pages that already loaded them pass them
 * in (`profileName`, `unread`), and the other pages start them early with preloadTabTopBar.
 */
export async function TabTopBar({
  current,
  profileName,
  unread,
}: {
  /** Marks the chip as the current page on /perfil. */
  current?: "perfil";
  /** The athlete profile name, when the page already loaded the profile. */
  profileName?: string | null;
  /** The unread notification count, when the page already loaded it. */
  unread?: number;
}) {
  const user = await requireUser();
  const [name, unreadCount] = await Promise.all([
    profileName !== undefined ? profileName : getProfile(user.id).then((p) => p.name),
    unread !== undefined ? unread : countUnreadNotifications(user.id),
  ]);
  const fullName = name || user.name || null;
  const label = shortDisplayName(fullName) ?? (user.username ? `@${user.username}` : "Mi perfil");
  const onProfile = current === "perfil";

  return (
    // 16px above the page header: its own margin in a plain flow, or the parent's gap-8
    // minus 16px when it is a direct child of a flex column (like PageHeader's spacing).
    <div className="mb-4 flex items-center justify-between gap-3 [.flex-col>&]:-mb-4">
      <BrandLogo variant="compact" width={72} className="shrink-0" />
      <div className="flex min-w-0 items-center gap-2">
        <Link
          href="/perfil"
          aria-label={`Ir a tu perfil: ${label}`}
          aria-current={onProfile ? "page" : undefined}
          className="flex h-11 min-w-0 items-center gap-2 rounded-full border border-brand-line bg-brand-tint py-1 pr-3.5 pl-1 text-ink shadow-[inset_0_1px_0_var(--color-brand-edge)] transition duration-(--dur-fast) hover:bg-brand-tint-strong active:scale-[0.98] motion-reduce:active:scale-100 aria-[current=page]:bg-brand-tint-strong"
        >
          <Avatar name={fullName} username={user.username || label} image={user.image} size="sm" />
          <span className="max-w-[9.5rem] truncate text-[14px] font-semibold">{label}</span>
        </Link>
        <NotificationBell unread={unreadCount} />
      </div>
    </div>
  );
}
