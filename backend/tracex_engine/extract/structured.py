"""Entities and attributions from parsed CDR, bank and subscriber rows.

The structured sources state their facts plainly, so they carry CONFIDENCE_CLEAR:
- a bank row's `account_holder` OWNS the account on that row;
- a UPI handle that is a phone number is a PHONE;
- a subscriber row (`sdr.csv`) is the only source of REGISTERED_TO, and never of OWNS.
"""

from dataclasses import dataclass

from tracex_engine.extract.entity_type import is_org_name, strip_org_marker
from tracex_engine.extract.records import (
    CONFIDENCE_CLEAR,
    Attribution,
    AttributionCode,
    IdentifierMention,
    IdKind,
    OrgMention,
    PersonMention,
    Relative,
)
from tracex_engine.ingest import BankRow, CdrRow, SdrRow, SourceRef
from tracex_engine.normalize import (
    Value,
    normalize_name,
    normalize_org_name,
    normalize_place,
)

# Account holders that say nothing: treated like a blank cell (no owner).
PLACEHOLDER_HOLDERS = frozenset(
    {
        "-",
        "n/a",
        "na",
        "nil",
        "none",
        "null",
        "unknown",
        "अज्ञात",
        "unknown person",
        "not known",
        "not available",
        "अज्ञात व्यक्ति",
    }
)


@dataclass(frozen=True)
class StructuredRecords:
    persons: tuple[PersonMention, ...] = ()
    orgs: tuple[OrgMention, ...] = ()
    identifiers: tuple[IdentifierMention, ...] = ()
    attributions: tuple[Attribution, ...] = ()


def is_usable_name(text: str) -> bool:
    """False for a blank cell, a placeholder (`-`, `unknown`) or text with no name in it."""
    return bool(normalize_name(text)) and " ".join(text.lower().split()) not in PLACEHOLDER_HOLDERS


def extract_cdr(row: CdrRow) -> StructuredRecords:
    """The two phone numbers of a call, each cited to the row."""
    return StructuredRecords(
        identifiers=(_phone(row.source, row.calling), _phone(row.source, row.called))
    )


def extract_bank(row: BankRow) -> StructuredRecords:
    """The account (with its IFSC), its holder, and the counterparty when it is a number."""
    account = IdentifierMention(
        kind=IdKind.ACCOUNT,
        raw_text=row.account.raw_text,
        normalized=row.account.normalized,
        source=row.source,
        confidence=CONFIDENCE_CLEAR,
        ifsc=row.ifsc,
    )
    identifiers = [account]
    if row.counterparty is not None:
        kind = IdKind.PHONE if row.counterparty_kind == "PHONE" else IdKind.ACCOUNT
        identifiers.append(
            IdentifierMention(
                kind=kind,
                raw_text=row.counterparty.raw_text,
                normalized=row.counterparty.normalized,
                source=row.source,
                confidence=CONFIDENCE_CLEAR,
            )
        )
    if not is_usable_name(row.holder):
        return StructuredRecords(identifiers=tuple(identifiers))
    org_name = normalize_org_name(strip_org_marker(row.holder)[0])
    persons: tuple[PersonMention, ...] = ()
    orgs: tuple[OrgMention, ...] = ()
    holder: PersonMention | OrgMention
    if is_org_name(row.holder) and org_name:
        holder = OrgMention(row.holder, org_name, row.source, CONFIDENCE_CLEAR)
        orgs = (holder,)
    else:
        holder = PersonMention(row.holder, normalize_name(row.holder), row.source, CONFIDENCE_CLEAR)
        persons = (holder,)
    owns = Attribution(holder, account, AttributionCode.OWNS, False, row.source, row.raw_line)
    return StructuredRecords(persons, orgs, tuple(identifiers), (owns,))


def extract_sdr(row: SdrRow) -> StructuredRecords:
    """The subscriber (REGISTERED_TO the number) with relative, locality and district if given.

    A placeholder subscriber (`-`) is no person: the phone is kept, nobody is registered to it.
    """
    phone = _phone(row.source, row.msisdn)
    if not is_usable_name(row.subscriber_name):
        return StructuredRecords(identifiers=(phone,))
    relative_name = normalize_name(row.relative_name)
    subscriber = PersonMention(
        raw_text=row.subscriber_name,
        normalized=normalize_name(row.subscriber_name),
        source=row.source,
        confidence=CONFIDENCE_CLEAR,
        role="subscriber",
        relative=Relative("relative", Value(row.relative_name, relative_name))
        if relative_name
        else None,
        locality=_optional(row.locality),
        district=_optional(row.district),
    )
    registered = Attribution(
        subscriber, phone, AttributionCode.REGISTERED_TO, False, row.source, row.raw_line
    )
    return StructuredRecords(
        persons=(subscriber,), identifiers=(phone,), attributions=(registered,)
    )


def _phone(source: SourceRef, value: Value) -> IdentifierMention:
    return IdentifierMention(
        kind=IdKind.PHONE,
        raw_text=value.raw_text,
        normalized=value.normalized,
        source=source,
        confidence=CONFIDENCE_CLEAR,
    )


def _optional(text: str) -> Value | None:
    return Value(text, normalize_place(text)) if text.strip() else None
