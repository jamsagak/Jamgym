/**
 * Letter-avatar tones, picked deterministically from the username: red-family steps only, so
 * fallbacks read as brand and never compete with the semantic green "trained today" ring.
 */
const TONES = [
  "bg-brand/25 text-accent-soft",
  "bg-brand-deep/70 text-ink",
  "bg-brand-tint-strong text-accent",
  "bg-brand/45 text-ink",
] as const;

function toneFor(username: string): string {
  let sum = 0;
  for (let i = 0; i < username.length; i++) sum += username.charCodeAt(i);
  return TONES[sum % TONES.length]!;
}

const BOXES = {
  sm: "size-8 text-sm",
  md: "size-11 text-lg",
  story: "size-14 text-xl",
  lg: "size-20 text-3xl",
} as const;

const RINGS = {
  success: "ring-2 ring-success ring-offset-2 ring-offset-canvas",
  brand: "ring-2 ring-brand-strong ring-offset-2 ring-offset-canvas",
} as const;

/**
 * Round profile photo or the first letter of the name. `image` is already resolved by the
 * server (custom avatar → Google photo → null; server/users/avatars.ts). `ring` marks
 * "trained today" / level.
 */
export function Avatar({
  name,
  username,
  image,
  size = "md",
  ring,
}: {
  name: string | null;
  username: string;
  image: string | null;
  /** sm 32px, md 44px, story 56px (avatar strips), lg 80px. */
  size?: "sm" | "md" | "story" | "lg";
  ring?: keyof typeof RINGS;
}) {
  const box = BOXES[size];
  const outline = ring ? RINGS[ring] : "ring-1 ring-hairline";
  // Never "@": a missing name falls back to the username without its handle sign.
  const label = (name || username || "?").trim().replace(/^@+/, "") || "?";
  if (image) {
    // Small external (Google) or private (/api/avatars) pictures: a plain <img>, no image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt="" referrerPolicy="no-referrer" className={`${box} ${outline} shrink-0 rounded-full object-cover`} />;
  }
  return (
    <span
      aria-hidden="true"
      className={`${box} ${outline} ${toneFor(username)} flex shrink-0 items-center justify-center rounded-full font-display font-extrabold`}
    >
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** "Nombre" + "@usuario" stacked, truncating. */
export function PersonName({ name, username, className = "" }: { name: string | null; username: string; className?: string }) {
  return (
    <span className={`flex min-w-0 flex-col ${className}`}>
      <span className="truncate text-[15px] font-semibold text-ink">{name || `@${username}`}</span>
      {name && <span className="num truncate text-meta text-muted">@{username}</span>}
    </span>
  );
}
