import type { ReactNode } from "react";

import { useUi } from "./context";
import { Icon, type IconName } from "./Icon";

/** Only two strengths exist. A weak pair is not a link and has no badge (DESIGN_RULES section 8). */
export type Strength = "strong" | "possible";

export interface StrengthBadgeProps {
  strength: Strength;
  /**
   * Admin review queue and graph only. The officer app ignores it:
   * no number appears on the first view there.
   */
  adminScore?: number;
  /**
   * Admin tables only: one line with the icon, one short word ("Strong", "Possible"), the score and a small
   * 3-step bar, so table rows stay short. All five channels of section 8 stay (colour, icon, words, border style,
   * bar). The page must say in words what the two levels mean.
   */
  compact?: boolean;
}

/** Same values as the API `LinkState` and `Band` schemas. packages/ui has no API types, so they are listed here. */
export type LinkStrengthState = "SUGGESTED" | "CONFIRMED" | "AUTO" | "REJECTED" | "UNDONE";
export type LinkStrengthBand = "HIGH" | "MEDIUM" | "LOW";

/**
 * The one rule for how strong a link reads, shared by the officer and admin apps (D90, D102).
 * A link that is already made (CONFIRMED or AUTO) reads Strong whatever its band. A link still waiting for
 * review follows its band: Strong from the high band, Possible from the medium band. "Waiting" is a status
 * shown beside the badge, never a lower strength (T-009).
 */
export const strengthOf = (state: LinkStrengthState, band: LinkStrengthBand): Strength =>
  state === "AUTO" || state === "CONFIRMED" ? "strong" : band === "HIGH" ? "strong" : "possible";

/** Colour + icon + words + border style + 3-step bar, so one failing channel leaves four. */
export function StrengthBadge({ strength, adminScore, compact }: StrengthBadgeProps) {
  const { app, t } = useUi();
  const filled = strength === "strong" ? 3 : 2;
  const words = compact
    ? t(strength === "strong" ? "graph.edge.strongShort" : "graph.edge.possibleShort")
    : t(strength === "strong" ? "strength.strong" : "strength.possible");
  return (
    <span
      className="tx-strength"
      data-strength={strength}
      data-compact={compact ? "true" : undefined}
    >
      <span className="tx-strength__head">
        <Icon name={strength} />
        <span className="tx-strength__words">{words}</span>
        {app === "admin" && adminScore !== undefined ? (
          <span className="tx-strength__score">{t("strength.score", { score: adminScore })}</span>
        ) : null}
      </span>
      <span
        className="tx-strength__bar"
        role="img"
        aria-label={t(strength === "strong" ? "strength.bar3" : "strength.bar2")}
      >
        {[1, 2, 3].map((step) => (
          <span key={step} className="tx-strength__step" data-filled={step <= filled} />
        ))}
      </span>
    </span>
  );
}

export interface BadgeProps {
  icon: IconName;
  /** Words are required: a badge is never a coloured dot. */
  children: ReactNode;
  kind?: "neutral" | "danger" | "check";
}

/** Small tag with icon + words, for example "Sent for approval" (DESIGN_RULES section 11). */
export function Badge({ icon, children, kind = "neutral" }: BadgeProps) {
  return (
    <span className="tx-badge" data-kind={kind}>
      <Icon name={icon} />
      <span>{children}</span>
    </span>
  );
}
