import { useId, useState, type ReactNode } from "react";

import { useUi } from "./context";
import { openChecks, saidAlready } from "./compare";
import { Icon } from "./Icon";

export interface Source {
  /** Case number as stored, for example "24/118". */
  caseNumber: string;
  /** Plain document type, for example "call record". */
  documentType: string;
  page?: number;
  line?: number;
}

/** "Case 24/118, call record, page 2, line 14"; page and line are left out when unknown. */
export function SourceLine({ source }: { source: Source }) {
  const { t } = useUi();
  const parts = [t("evidence.case", { case: source.caseNumber }), source.documentType];
  if (source.page !== undefined) parts.push(t("evidence.page", { page: source.page }));
  if (source.line !== undefined) parts.push(t("evidence.line", { line: source.line }));
  return <span className="tx-source">{parts.join(", ")}</span>;
}

/** "Where this came from": one source line per document, in order. */
export function EvidenceSource({ sources }: { sources: Source[] }) {
  const { t } = useUi();
  const headingId = useId();
  return (
    <section className="tx-section" aria-labelledby={headingId}>
      <h2 className="tx-section__title" id={headingId}>
        {t("evidence.heading")}
      </h2>
      <ul className="tx-plainlist" role="list">
        {sources.map((source, index) => (
          <li key={`${index}-${source.caseNumber}-${source.documentType}`}>
            <SourceLine source={source} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface Reason {
  /** One plain sentence, 12 words or fewer. */
  text: string;
  source?: Source;
}

/**
 * How a check came out: clear (agrees or nothing found), neutral (partly alike, says nothing for or
 * against), differs (something found) or unknown (could not check).
 */
export type CheckTone = "clear" | "neutral" | "differs" | "unknown";

/** One check the engine ran, as a plain sentence. `detail` is what it looked at, for example both names. */
export interface CheckLine {
  text: string;
  tone: CheckTone;
  detail?: string;
  /** The "Why it may be wrong" list already says this, so it is not said twice. */
  repeated?: boolean;
}

const CLEAR_OUTCOMES = new Set(["AGREE", "NONE"]);
const NEUTRAL_OUTCOMES = new Set(["PARTIAL"]);
const DIFFERS_OUTCOMES = new Set(["DIFFER", "CONFLICT", "FOUND"]);

/** An outcome the page does not know counts as unknown, so it never reads as "clean". */
export function checkTone(outcome: string): CheckTone {
  if (CLEAR_OUTCOMES.has(outcome)) return "clear";
  if (NEUTRAL_OUTCOMES.has(outcome)) return "neutral";
  return DIFFERS_OUTCOMES.has(outcome) ? "differs" : "unknown";
}

/** The parts of a stored check that the page reads. */
export interface StoredCheck {
  outcome: string;
  template_key: string;
  sides: { record: number; values: string[] }[];
}

/**
 * Turns the stored checks into lines. A check the catalog has no words for becomes an empty unknown line:
 * never shown as a key, but it stops "Nothing found".
 * A payload stored before checks existed has none: the result is empty and the page keeps its old wording.
 */
export function checkLines(
  checks: readonly StoredCheck[] | undefined,
  sentence: (templateKey: string) => string | undefined,
  name: (value: string) => string = (value) => value,
  against: readonly { template_key: string; params: unknown }[] = [],
): CheckLine[] {
  const lines: CheckLine[] = [];
  for (const check of checks ?? []) {
    const text = sentence(check.template_key);
    if (text === undefined) {
      // Words this page does not know (a newer server): nothing is shown, but the page must not call it clean.
      lines.push({ text: "", tone: "unknown" });
      continue;
    }
    const line: CheckLine = { text, tone: checkTone(check.outcome) };
    const sides = [...check.sides]
      .sort((x, y) => x.record - y.record)
      .map((side) => side.values.map(name).join(", "))
      .filter(Boolean);
    if (sides.length > 0) line.detail = sides.join(" / ");
    if (saidAlready(check.template_key, against)) line.repeated = true;
    lines.push(line);
  }
  return lines;
}

export interface ReasonListProps {
  /** "Why we think so". */
  support: Reason[];
  /** "Why it may be wrong". */
  against: Reason[];
  /**
   * The checks that ran. "Nothing found against this link." shows only when `against` is empty and
   * no check differs or could not be made. Left out for an older explanation: then the old wording stays.
   */
  checks?: CheckLine[];
}

function ReasonItems({ reasons, kind }: { reasons: Reason[]; kind: "support" | "against" }) {
  const { t } = useUi();
  return (
    <ul className="tx-reasons" role="list">
      {reasons.map((reason, index) => (
        <li key={`${index}-${reason.text}`} className="tx-reason" data-kind={kind}>
          <Icon name={kind === "support" ? "confirm" : "possible"} />
          <span className="tx-reason__body">
            <span className="tx-sr-only">
              {t(kind === "support" ? "reasons.supportSr" : "reasons.againstSr")}{" "}
            </span>
            <span className="tx-reason__text">{reason.text}</span>
            {reason.source ? <SourceLine source={reason.source} /> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

const CHECK_ICON = {
  clear: "confirm",
  neutral: "info",
  differs: "possible",
  unknown: "possible",
} as const;

function CheckItems({ checks }: { checks: CheckLine[] }) {
  return (
    <ul className="tx-reasons" role="list">
      {checks.map((check, index) => (
        <li key={`${index}-${check.text}`} className="tx-reason" data-kind={`check-${check.tone}`}>
          <Icon name={CHECK_ICON[check.tone]} />
          <span className="tx-reason__body">
            <span className="tx-reason__text">{check.text}</span>
            {check.detail ? <span className="tx-source">{check.detail}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The routine checks, for "More detail": the ones that came out clear and the ones already said above. */
export function RoutineChecks({ checks }: { checks: CheckLine[] }) {
  const { t } = useUi();
  const open = new Set(openChecks(checks));
  const rest = checks.filter((check) => !open.has(check) && check.text !== "");
  if (rest.length === 0) return null;
  return (
    <>
      <p className="tx-body">{t("reasons.checks")}</p>
      <CheckItems checks={rest} />
    </>
  );
}

/**
 * Both sections always appear; if nothing is against the link, it says so, so the
 * officer sees that the system looked (DESIGN_RULES section 9). It never says so when a check
 * differs or could not be made (T-020, D115): those checks are listed instead. The page puts the
 * others in "More detail" with `RoutineChecks`.
 */
export function ReasonList({ support, against, checks = [] }: ReasonListProps) {
  const { t } = useUi();
  const forId = useId();
  const againstId = useId();
  const allClear = checks.every((check) => check.tone === "clear");
  const shown = openChecks(checks).filter((check) => check.text !== "");
  return (
    <>
      <section className="tx-section" aria-labelledby={forId}>
        <h2 className="tx-section__title" id={forId}>
          {t("reasons.for")}
        </h2>
        <ReasonItems reasons={support} kind="support" />
      </section>
      <section className="tx-section" aria-labelledby={againstId}>
        <h2 className="tx-section__title" id={againstId}>
          {t("reasons.against")}
        </h2>
        {against.length > 0 ? (
          <ReasonItems reasons={against} kind="against" />
        ) : allClear ? (
          <p className="tx-body">{t("reasons.noneAgainst")}</p>
        ) : null}
        {shown.length > 0 ? <CheckItems checks={shown} /> : null}
      </section>
    </>
  );
}

export interface MoreDetailProps {
  /** Override the default "More detail". */
  label?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** The one disclosure, closed by default. A real button: Enter and Space work. */
export function MoreDetail({ label, defaultOpen = false, children }: MoreDetailProps) {
  const { t } = useUi();
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <div className="tx-detail" data-open={open ? "true" : undefined}>
      <button
        type="button"
        className="tx-detail__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={open ? "open" : "next"} />
        <span>{label ?? t("detail.label")}</span>
      </button>
      <div id={panelId} className="tx-detail__panel" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
