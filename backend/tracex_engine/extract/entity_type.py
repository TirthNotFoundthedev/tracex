"""Whether a written name is a person or an organisation: one rule for free text and bank rows.

An explicit marker (`M/s`, `Messrs`, `मेसर्स`) makes an organisation. Free text without a marker
reads a name as an organisation only when it ends in legal-suffix words after at least two name
words (`Shree Balaji Traders`) or as two or more suffix words (`Gupta Trading Co`); `Ramesh Co`
and `Pvt Ramesh Kumar` stay persons there, and a person fact written right after the name
(`Ramesh Co, aged 40`) also keeps it a person. A bank row has no such cue, so an ambiguous
holder (one name word and one suffix word, no marker: `Balaji Traders`) stays an organisation
(D107): ORG pairs are never auto-linked, PERSON pairs can be.
"""

import re

from tracex_engine.extract.patterns import ORG_MARKER
from tracex_engine.normalize import DEV_ORG_SUFFIXES, ORG_SUFFIXES

_LEADING_MARKER = re.compile(rf"\s*(?:{ORG_MARKER}|मेसर्स)\.?\s+")


def strip_org_marker(raw: str) -> tuple[str, bool]:
    """The name without a leading organisation marker, and whether there was one."""
    marker = _LEADING_MARKER.match(raw)
    return (raw[marker.end() :], True) if marker else (raw, False)


def is_org_by_suffix(raw: str) -> bool:
    """True when the name ends in legal-suffix words that make it an organisation."""
    words = [w.strip(".,").lower() for w in raw.split()]
    suffixes = ORG_SUFFIXES | DEV_ORG_SUFFIXES
    run = 0
    while run < len(words) and words[-1 - run] in suffixes:
        run += 1
    return run > 0 and (run >= 2 or len(words) - run >= 2)


def is_org_name(raw: str) -> bool:
    """True when a bank-row holder is an organisation: a marker, or any legal-suffix word."""
    name, marked = strip_org_marker(raw)
    if marked:
        return True
    lowered = name.lower()
    words = set(re.findall(r"[a-z]+", lowered)) | {w.strip(".,") for w in lowered.split()}
    return bool(words & (ORG_SUFFIXES | DEV_ORG_SUFFIXES))
