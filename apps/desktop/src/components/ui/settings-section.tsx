import type { ReactNode } from "react";

/**
 * A titled block on the settings page: the title sits above one rounded surface.
 * `list` holds setting rows separated by hairlines; `panel` holds free-form content.
 */
export function SettingsSection({
  title,
  description,
  anchor,
  variant = "panel",
  children,
}: {
  title: string;
  description?: string;
  /** `data-settings-section` value the Quick Start tour scrolls to. */
  anchor?: string;
  variant?: "list" | "panel";
  children: ReactNode;
}) {
  return (
    <section data-settings-section={anchor} aria-label={title} className="space-y-2">
      <div className="px-1">
        <h3 className="text-[13px] font-semibold text-foreground">{title}</h3>
        {description && (
          <p className="mt-0.5 max-w-prose text-xs leading-relaxed text-muted">{description}</p>
        )}
      </div>
      <div className={variant === "list" ? "settings-group" : "settings-card"}>{children}</div>
    </section>
  );
}
