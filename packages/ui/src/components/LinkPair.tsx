import { Icon, type IconName } from "./Icon";
import { StrengthBadge, type Strength } from "./strength";

export interface PairRecord {
  id: string;
  icon: IconName;
  /** The item as stored: a name, a number. */
  value: string;
  /** Numbers and IDs use mono; names use the text font. */
  mono?: boolean;
  /** "Case C-102" or "Case C-102, title". */
  caseLine: string;
}

export interface LinkPairProps {
  records: PairRecord[];
  /** Left out for a link that was rejected or undone: it has no strength to show. */
  strength?: Strength;
  adminScore?: number;
}

/**
 * The two records of a link side by side with a join between them, so they can be compared at a glance.
 * The join is solid for a strong match and dashed for a possible one, like the lines of the graph.
 */
export function LinkPair({ records, strength, adminScore }: LinkPairProps) {
  return (
    <div className="tx-pair" data-strength={strength}>
      {strength ? (
        <StrengthBadge strength={strength} {...(adminScore === undefined ? {} : { adminScore })} />
      ) : null}
      <ul className="tx-pair__records">
        {records.map((record) => (
          <li key={record.id} className="tx-pair__record">
            <span className="tx-pair__case">{record.caseLine}</span>
            <span className="tx-pair__item">
              <Icon name={record.icon} />
              <span className={record.mono ? "tx-pair__value tx-mono" : "tx-pair__value"}>
                {record.value}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
