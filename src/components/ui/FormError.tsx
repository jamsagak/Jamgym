import { CircleAlert } from "lucide-react";

/**
 * Error message: the danger color (pink-magenta, distinct from the brand red) plus an
 * icon, so an error never reads as a branded highlight and does not rely on color alone.
 */
export function FormError({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <p role="alert" className={`flex items-start gap-1.5 text-sm text-danger ${className}`}>
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
