import type { CompareRow } from "./compare";
import { useUi } from "./context";
import { Icon, type IconName } from "./Icon";
import { StrengthBadge, type Strength } from "./strength";

export interface PairRecord {
  id: string;
  icon: IconName;
  /** What the item is, in words: "Person", "Phone number". */
  typeLabel: string;
  /** The item as stored: a name, a number. */
  value: string;
  /** Numbers and IDs use mono; names use the text font. */
  mono?: boolean;
  /** "Case C-102". */
  caseLabel: string;
  caseTitle?: string | undefined;
}

export interface LinkPairProps {
  records: PairRecord[];
  /** Left out for a link that was rejected or undone: it has no strength to show. */
  strength?: Strength;
  adminScore?: number;
  /** Why a person has to look, under the strength. */
  notes?: string[];
  /** The facts both records have, conflicts first (see `compareRows`). */
  rows?: CompareRow[];
}

/**
 * The comparison sheet: the two records of a link in two columns under one strength, a fact per row, so the same
 * fact of both records is on one line. A row that differs says so in words with an icon, not only by its colour.
 * The roles are written out because a phone lays the rows out as a grid, which can drop the table meaning.
 */
export function LinkPair({ records, strength, adminScore, notes = [], rows = [] }: LinkPairProps) {
  const { t } = useUi();
  const [first, second] = records;
  const sameType = first !== undefined && first.typeLabel === second?.typeLabel;
  return (
    <div className="tx-pair" data-strength={strength}>
      {strength ? (
        <StrengthBadge strength={strength} {...(adminScore === undefined ? {} : { adminScore })} />
      ) : null}
      {notes.length > 0 ? (
        <ul className="tx-pair__notes" role="list">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <table className="tx-compare" role="table">
        <caption className="tx-sr-only">{t("compare.caption")}</caption>
        <thead role="rowgroup">
          <tr role="row">
            <td role="cell" className="tx-compare__corner" />
            {records.map((record) => (
              <th key={record.id} scope="col" role="columnheader">
                <span className="tx-compare__case">{record.caseLabel}</span>
                {record.caseTitle ? (
                  <span className="tx-compare__title">{record.caseTitle}</span>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr role="row" className="tx-compare__item">
            <th scope="row" role="rowheader">
              {first ? <Icon name={first.icon} /> : null}
              <span>
                {sameType || !second
                  ? first?.typeLabel
                  : `${first?.typeLabel} / ${second.typeLabel}`}
              </span>
            </th>
            {records.map((record) => (
              <td key={record.id} role="cell">
                <span className={record.mono ? "tx-compare__value tx-mono" : "tx-compare__value"}>
                  {record.value}
                </span>
              </td>
            ))}
          </tr>
          {rows.map((row) => (
            <tr key={row.id} role="row" data-outcome={row.outcome}>
              <th scope="row" role="rowheader">
                <span>{row.label}</span>
                {row.outcome ? (
                  <span className="tx-compare__mark">
                    <Icon name={row.outcome === "differs" ? "possible" : "confirm"} />
                    <span>{t(`compare.${row.outcome}`)}</span>
                  </span>
                ) : null}
              </th>
              {row.values.map((value, index) => (
                <td key={records[index]?.id ?? index} role="cell">
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
