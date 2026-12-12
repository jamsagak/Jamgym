/** Round profile photo (Google) or the first letter of the name. */
export function Avatar({
  name,
  username,
  image,
  size = "md",
}: {
  name: string | null;
  username: string;
  image: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const box = size === "lg" ? "size-20 text-3xl" : size === "sm" ? "size-8 text-sm" : "size-11 text-lg";
  const label = (name || username || "?").trim();
  if (image) {
    // Google profile photos are external and tiny: a plain <img> avoids image-optimizer config.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt="" referrerPolicy="no-referrer" className={`${box} shrink-0 rounded-full object-cover`} />;
  }
  return (
    <span
      aria-hidden="true"
      className={`${box} flex shrink-0 items-center justify-center rounded-full bg-zinc-800 font-semibold text-zinc-300`}
    >
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** "Nombre" + "@usuario" stacked, truncating. */
export function PersonName({ name, username, className = "" }: { name: string | null; username: string; className?: string }) {
  return (
    <span className={`flex min-w-0 flex-col ${className}`}>
      <span className="truncate font-medium">{name || `@${username}`}</span>
      {name && <span className="truncate text-xs text-zinc-400">@{username}</span>}
    </span>
  );
}
