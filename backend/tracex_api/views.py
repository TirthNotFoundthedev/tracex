"""Loading and serialising case data through the policy (R5): no route returns case data
without passing the objects built here.

Everything a caller may see of a case, entity, link or stub is decided in this module from the
principal and the database rows; the routes only choose which objects to show. Hidden things
never reach a serializer: a redacted link becomes a stub, a hidden one does not exist.
"""

import copy
import re
import uuid
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from tracex_api.context import Ctx, iso
from tracex_api.db import Row, many, need, one
from tracex_api.errors import ApiError
from tracex_api.policy import (
    MASKED_TYPES,
    VISIBLE_LINK_STATES,
    CaseFact,
    LinkAccess,
    allowed_actions,
    decision_block,
    final_block,
    link_access,
    mask_value,
    may_name_actor,
)
from tracex_api.security import CursorError, open_cursor, seal_cursor

# A phone in free text: 10 digits with a short run (up to 3) of spaces, line breaks or dashes
# (hyphen, en dash, em dash) between any two of them, and an optional `+91`, `91` or `0` in front
# (TIR-107, TIR-114). Spaced or dashed forms must start with 6 to 9 so dates and serial numbers
# are left alone. The run is bounded, so a long line cannot slow the match down.
_SEP = r"[\s\-–—]{0,3}"
_SPACED_PHONE = rf"[6-9](?:{_SEP}\d){{9}}(?!\d)"
DIGITS_10 = re.compile(
    rf"(?<![\d])(?:\+{_SEP}91{_SEP}|(?:91|0){_SEP}(?={_SPACED_PHONE}))?"
    rf"(?:\d{{10}}|{_SPACED_PHONE})(?![\d])"
)
# A UPI ID that is a phone number: digits, then `@` and the handle.
UPI_ID = re.compile(r"^[+\d\s-]{10,}@[A-Za-z][A-Za-z0-9.]*$")
DIGITS_LONG = re.compile(r"(?<![\d])\d{11,18}(?![\d])")
STUB_MESSAGE_KEY = "access.stub.connection_exists"
# Links whose evidence can carry a full number: an identifier link, or a person or organisation
# link that shares an identifier (TIR-114). Vehicle links are included so none is left out.
MASKED_LINK_TYPES = MASKED_TYPES | {"PERSON", "ORG", "VEHICLE"}


def as_uuid(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


# ----------------------------------------------------------------------------------------------
# paging


def canonical_filters(filters: dict[str, Any]) -> str:
    return "|".join(f"{k}={filters[k]}" for k in sorted(filters) if filters[k] is not None)


def _open_page_cursor(ctx: Ctx, cursor: str, bound: str) -> dict[str, Any]:
    """Open a list cursor and check it is bound to this reader, route and filters (422 if not)."""
    invalid_cursor = ApiError("VALIDATION_FAILED", [{"field": "cursor", "code": "invalid_cursor"}])
    try:
        payload = open_cursor(ctx.state.settings.cursor_key, cursor, ctx.now())
    except CursorError as exc:
        raise invalid_cursor from exc
    if payload.get("b") != bound:
        raise invalid_cursor
    return payload


def page_slice[T](
    ctx: Ctx,
    items: Sequence[T],
    limit: int,
    cursor: str | None,
    filters: dict[str, Any],
    route: str,
) -> tuple[Sequence[T], str | None]:
    """Offset paging inside an authenticated-encrypted cursor bound to reader, route, filters."""
    offset = 0
    bound = f"{ctx.me.user_id}|{route}|{canonical_filters(filters)}"
    if cursor is not None:
        payload = _open_page_cursor(ctx, cursor, bound)
        if not isinstance(payload.get("o"), int):
            raise ApiError("VALIDATION_FAILED", [{"field": "cursor", "code": "invalid_cursor"}])
        offset = int(payload["o"])
    chunk = items[offset : offset + limit]
    more = offset + limit < len(items)
    token = (
        seal_cursor(ctx.state.settings.cursor_key, {"b": bound, "o": offset + limit}, ctx.now())
        if more
        else None
    )
    return chunk, token


def page_after[T](
    ctx: Ctx,
    items: Sequence[T],
    limit: int,
    cursor: str | None,
    filters: dict[str, Any],
    route: str,
    position: Callable[[T], tuple[datetime, str]],
) -> tuple[Sequence[T], str | None]:
    """Paging for a list ordered by `(updated_at desc, id)`. The cursor holds the position of the
    last row shown, not a count of rows, so a row withdrawn or decided that was already shown
    cannot make the next page skip a row. Known limit: a row not shown yet that is decided between
    two pages gets a new `updated_at`, moves in front of the cursor, and is missed by the next page
    (a missed link, never a wrong one; the next full read shows it)."""
    ordered = sorted(items, key=lambda item: position(item)[1])
    ordered.sort(key=lambda item: position(item)[0], reverse=True)
    bound = f"{ctx.me.user_id}|{route}|{canonical_filters(filters)}"
    if cursor is not None:
        payload = _open_page_cursor(ctx, cursor, bound)
        try:
            last_at = datetime.fromisoformat(str(payload["t"]))
            last_id = str(payload["i"])
        except (KeyError, ValueError) as exc:
            raise ApiError(
                "VALIDATION_FAILED", [{"field": "cursor", "code": "invalid_cursor"}]
            ) from exc
        ordered = [
            item
            for item in ordered
            if position(item)[0] < last_at
            or (position(item)[0] == last_at and position(item)[1] > last_id)
        ]
    chunk = ordered[:limit]
    if len(ordered) <= limit:
        return chunk, None
    last_at, last_id = position(chunk[-1])
    token = seal_cursor(
        ctx.state.settings.cursor_key,
        {"b": bound, "t": last_at.isoformat(), "i": last_id},
        ctx.now(),
    )
    return chunk, token


# ----------------------------------------------------------------------------------------------
# cases and entities


def case_row(ctx: Ctx, case_id: str) -> Row | None:
    key = as_uuid(case_id)
    if key is None:
        return None
    return one(
        ctx.conn,
        "SELECT c.*, d.name AS district_name FROM cases c JOIN districts d ON d.id = c.district_id "
        "WHERE c.id = %s",
        (key,),
    )


def case_ref(row: Row, with_title: bool = True) -> dict[str, Any]:
    out: dict[str, Any] = {
        "case_id": str(row["id"]),
        "case_number": row["case_number"],
        "district_id": str(row["district_id"]),
    }
    if with_title:
        out["title"] = row["title"]
    return out


def case_visible(ctx: Ctx, row: Row) -> bool:
    return ctx.me.can_view_case(str(row["id"]), str(row["district_id"]))


def entity_row(ctx: Ctx, entity_id: str) -> Row | None:
    key = as_uuid(entity_id)
    if key is None:
        return None
    return one(
        ctx.conn,
        "SELECT e.*, c.district_id, c.case_number, c.title FROM entities e "
        "JOIN cases c ON c.id = e.case_id WHERE e.id = %s",
        (key,),
    )


def entity_rows(ctx: Ctx, ids: Iterable[Any]) -> dict[str, Row]:
    keys = list(set(ids))
    if not keys:
        return {}
    rows = many(
        ctx.conn,
        "SELECT e.*, c.district_id, c.case_number, c.title FROM entities e "
        "JOIN cases c ON c.id = e.case_id WHERE e.id = ANY(%s)",
        (keys,),
    )
    return {str(r["id"]): r for r in rows}


def grant_far_entity(ctx: Ctx, entity_id: str) -> Row | None:
    """A live grant of the caller whose far entity is this one."""
    return one(
        ctx.conn,
        "SELECT g.* FROM access_grants g JOIN links l USING (link_id) "
        "WHERE g.holder_id = %s AND g.far_entity_id = %s AND g.state = 'ACTIVE' "
        "AND g.expires_at > %s AND l.state = ANY(%s)",
        (uuid.UUID(ctx.me.user_id), uuid.UUID(entity_id), ctx.now(), sorted(VISIBLE_LINK_STATES)),
    )


def has_full_values(ctx: Ctx, case_id: str, district_id: str, via_grant: bool = False) -> bool:
    """PHONE and ACCOUNT values show in full only to who may read the case's source lines."""
    if ctx.me.can_read_source(case_id, district_id):
        return True
    return via_grant and ctx.me.role != "JUNIOR"


@dataclass
class LinkFacts:
    row: Row
    a: CaseFact
    b: CaseFact
    access: LinkAccess
    via_grant: bool

    @property
    def link_id(self) -> str:
        return str(self.row["link_id"])


def link_facts(ctx: Ctx, rows: Sequence[Row]) -> list[LinkFacts]:
    cases = ctx.case_facts(
        [str(r["case_a_id"]) for r in rows] + [str(r["case_b_id"]) for r in rows]
    )
    out = []
    for r in rows:
        a, b = cases[str(r["case_a_id"])], cases[str(r["case_b_id"])]
        access = link_access(ctx.me, str(r["link_id"]), r["state"], a, b)
        both = ctx.me.can_view_case(a.case_id, a.district_id) and ctx.me.can_view_case(
            b.case_id, b.district_id
        )
        out.append(LinkFacts(r, a, b, access, access is LinkAccess.ALLOW and not both))
    return out


def link_row(ctx: Ctx, link_id: str) -> Row | None:
    key = as_uuid(link_id)
    if key is None:
        return None
    return one(ctx.conn, "SELECT * FROM links WHERE link_id = %s", (key,))


def facts_for_links_of(ctx: Ctx, entity_ids: Sequence[str]) -> list[LinkFacts]:
    keys = [uuid.UUID(e) for e in entity_ids]
    rows = many(
        ctx.conn,
        "SELECT * FROM links WHERE (entity_a_id = ANY(%s) OR entity_b_id = ANY(%s)) "
        "AND state <> 'WITHDRAWN' ORDER BY updated_at DESC, link_id",
        (keys, keys),
    )
    return link_facts(ctx, rows)


def granted_link_facts(ctx: Ctx, grant: Row) -> LinkFacts:
    """The one link a grant opens, as the entity read and the link list both show it."""
    row = need(link_row(ctx, str(grant["link_id"])))
    return link_facts(ctx, [row])[0]


def counts_as_connection(f: LinkFacts) -> bool:
    return f.access is LinkAccess.ALLOW and f.row["state"] in VISIBLE_LINK_STATES


def entity_group(entity_type: str, display_value: str) -> str:
    """The heading an item is listed under. Matching treats a UPI ID that is a phone number as a
    PHONE; it is not shown as a phone number (TIR-107)."""
    if entity_type == "PHONE" and UPI_ID.match(display_value.strip()):
        return "UPI"
    return entity_type


def entity_summaries(ctx: Ctx, rows: Sequence[Row]) -> list[dict[str, Any]]:
    """EntitySummary for entities the caller may see in full (own case or jurisdiction), or the
    far entity of a grant (restricted to the granted link)."""
    ids = [str(r["id"]) for r in rows]
    stats: dict[str, dict[str, Any]] = {
        i: {"count": 0, "hidden": False, "review": False} for i in ids
    }
    for f in facts_for_links_of(ctx, ids):
        for end in (str(f.row["entity_a_id"]), str(f.row["entity_b_id"])):
            if end not in stats:
                continue
            if counts_as_connection(f):
                stats[end]["count"] += 1
                if f.row["state"] == "SUGGESTED":
                    stats[end]["review"] = True
            elif f.access is LinkAccess.REDACTED:
                stats[end]["hidden"] = True
    out = []
    for r in rows:
        eid = str(r["id"])
        case_id, district = str(r["case_id"]), str(r["district_id"])
        grant = None if ctx.me.can_view_case(case_id, district) else grant_far_entity(ctx, eid)
        full = has_full_values(ctx, case_id, district, via_grant=grant is not None)
        masked = r["type"] in MASKED_TYPES and not full
        entry: dict[str, Any] = {
            "entity_id": eid,
            "case_id": case_id,
            "type": r["type"],
            "group": entity_group(r["type"], r["display_value"]),
            "display_value": mask_value(r["type"], r["display_value"])
            if masked
            else r["display_value"],
            "masked": masked,
            "link_count": 1 if grant else stats[eid]["count"],
            "has_hidden_connection": False if grant else stats[eid]["hidden"],
            "needs_review": False if grant else stats[eid]["review"],
            "via_grant": grant is not None,
        }
        out.append(entry)
    return out


def entity_summary(ctx: Ctx, row: Row) -> dict[str, Any]:
    return entity_summaries(ctx, [row])[0]


# ----------------------------------------------------------------------------------------------
# stubs


def stub_request_state(ctx: Ctx, stub_id: Any) -> tuple[str, str | None]:
    latest = one(
        ctx.conn,
        "SELECT state, requested_at FROM access_requests WHERE stub_id = %s "
        "ORDER BY requested_at DESC LIMIT 1",
        (stub_id,),
    )
    if latest is None or latest["state"] in ("WITHDRAWN", "APPROVED"):
        return "NONE", None
    status = {"PENDING": "PENDING", "DENIED": "DENIED", "EXPIRED": "EXPIRED"}[latest["state"]]
    return status, iso(latest["requested_at"])


def stub_for(ctx: Ctx, f: LinkFacts) -> dict[str, Any]:
    """The stub of a REDACTED link for the caller: bound to (caller, link), created on first
    sight. `near_entity_id` is the caller's own side."""
    near = near_entity(ctx, f)
    holder = uuid.UUID(ctx.me.user_id)
    row = one(
        ctx.conn,
        "SELECT * FROM stubs WHERE holder_user_id = %s AND link_id = %s",
        (holder, f.row["link_id"]),
    )
    if row is None:
        row = one(
            ctx.conn,
            "INSERT INTO stubs (holder_user_id, link_id, near_entity_id) VALUES (%s, %s, %s) "
            "RETURNING *",
            (holder, f.row["link_id"], near),
        )
    row = need(row)
    status, at = stub_request_state(ctx, row["stub_id"])
    return stub_out(row, status, at)


def stub_out(row: Row, status: str, requested_at: str | None) -> dict[str, Any]:
    return {
        "redacted": True,
        "stub_id": str(row["stub_id"]),
        "near_entity_id": str(row["near_entity_id"]),
        "connection_exists": True,
        "access_request": {"status": status, "requested_at": requested_at},
        "message_key": STUB_MESSAGE_KEY,
    }


def near_entity(ctx: Ctx, f: LinkFacts) -> uuid.UUID:
    """The end of the link on the caller's visible side (the first visible end)."""
    if ctx.me.can_view_case(f.a.case_id, f.a.district_id):
        return f.row["entity_a_id"]  # type: ignore[no-any-return]
    return f.row["entity_b_id"]  # type: ignore[no-any-return]


def collapse_hidden(ctx: Ctx, facts: Iterable[LinkFacts]) -> list[LinkFacts]:
    """One hidden link per visible entity, however many there are (TIR-100). Every hidden match
    of an entity collapses into one restricted marker, so no response lets a viewer count hidden
    links or cases.

    The choice is stable for each viewer, so a new hidden link never changes the stub they hold:
    first the link with the viewer's waiting request, then the link of the viewer's oldest stub
    for it, then the lowest link id (a choice that carries no information). Once the chosen link
    is granted it is no longer hidden and the next one stands in."""
    hidden = [f for f in facts if f.access is LinkAccess.REDACTED]
    if not hidden:
        return []
    me = uuid.UUID(ctx.me.user_id)
    keys = [f.row["link_id"] for f in hidden]
    waiting = {
        r["link_id"]
        for r in many(
            ctx.conn,
            "SELECT s.link_id FROM access_requests a JOIN stubs s ON s.stub_id = a.stub_id "
            "WHERE a.requester_id = %s AND a.state = 'PENDING' AND s.link_id = ANY(%s)",
            (me, keys),
        )
    }
    seen = {
        r["link_id"]: r["created_at"]
        for r in many(
            ctx.conn,
            "SELECT link_id, created_at FROM stubs WHERE holder_user_id = %s AND link_id = ANY(%s)",
            (me, keys),
        )
    }
    epoch = datetime.min.replace(tzinfo=UTC)

    def rank(f: LinkFacts) -> tuple[int, int, datetime, str]:
        link = f.row["link_id"]
        return (
            0 if link in waiting else 1,
            0 if link in seen else 1,
            seen.get(link, epoch),
            str(link),
        )

    chosen: dict[uuid.UUID, LinkFacts] = {}
    for f in hidden:
        near = near_entity(ctx, f)
        held = chosen.get(near)
        if held is None or rank(f) < rank(held):
            chosen[near] = f
    return sorted(chosen.values(), key=lambda f: str(f.row["link_id"]))


def is_current_stub(ctx: Ctx, f: LinkFacts) -> bool:
    """True when `f` is the link that stands for its near entity for this viewer. A stub of any
    other hidden link of that entity answers like an id that does not exist."""
    near = near_entity(ctx, f)
    same = [
        g
        for g in facts_for_links_of(ctx, [str(near)])
        if g.access is LinkAccess.REDACTED and near_entity(ctx, g) == near
    ]
    chosen = collapse_hidden(ctx, same)
    return bool(chosen) and chosen[0].row["link_id"] == f.row["link_id"]


def stubs_for(ctx: Ctx, facts: Iterable[LinkFacts]) -> list[dict[str, Any]]:
    stubs = [stub_for(ctx, f) for f in collapse_hidden(ctx, facts)]
    return sorted(stubs, key=lambda s: s["stub_id"])


# ----------------------------------------------------------------------------------------------
# links and explanations


def link_cases(f: LinkFacts) -> list[str]:
    return [f.a.case_id, f.b.case_id]


def overlay_history(ctx: Ctx, link_id: Any) -> list[Row]:
    return many(ctx.conn, "SELECT * FROM link_history WHERE link_id = %s ORDER BY id", (link_id,))


ENGINE_REASON_CODES = frozenset({"DEMOTED", "PROMOTED", "WITHDRAWN"})
# Evidence params that name a case. The engine writes its own case id there (`C-<district
# code><serial>`), which looks like a case number but is not one (TIR-123, TIR-124).
CASE_PARAMS = ("case_a", "case_b")


def name_cases(params: dict[str, Any], numbers: dict[str, str]) -> dict[str, Any]:
    """`params` with each engine case id replaced by the case number the reader sees. `numbers`
    holds the two end cases of one link, which the reader may already see in `ends` and in the
    cited sources; an id outside them is not a case of this link and is not passed on."""
    return {
        key: numbers.get(str(value), "") if key in CASE_PARAMS else value
        for key, value in params.items()
    }


def end_case_numbers(ctx: Ctx, f: LinkFacts) -> dict[str, str]:
    """Case number by engine case id for the two end cases of a link."""
    rows = (case_row_for(ctx, end.case_id) for end in (f.a, f.b))
    return {r["engine_case_id"]: r["case_number"] for r in rows}


def explanation_payload(ctx: Ctx, f: LinkFacts) -> dict[str, Any]:
    """The stored payload with the read-time overlay (architecture section 6): state and history
    from Postgres, engine ids replaced by API ids, document ids by `documents.id`, the optional
    `page`, `document_type` and `case_number` of each source added, then masking."""
    payload: dict[str, Any] = copy.deepcopy(f.row["explanation"])
    row = f.row
    entities = {
        e["engine_entity_id"]: str(e["id"])
        for e in many(
            ctx.conn,
            "SELECT id, engine_entity_id FROM entities WHERE id = ANY(%s)",
            ([row["entity_a_id"], row["entity_b_id"]],),
        )
    }
    cases = {
        c["engine_case_id"]: c
        for c in many(
            ctx.conn,
            "SELECT id, engine_case_id, case_number FROM cases WHERE id = ANY(%s)",
            ([row["case_a_id"], row["case_b_id"]],),
        )
    }
    documents = {
        (d["engine_case_id"], d["file_name"]): d
        for d in many(
            ctx.conn,
            "SELECT d.id, d.file_name, d.doc_type, c.engine_case_id FROM documents d "
            "JOIN cases c ON c.id = d.case_id JOIN upload_batches b ON b.id = d.batch_id "
            "WHERE d.case_id = ANY(%s) AND b.status <> 'FAILED'",
            ([row["case_a_id"], row["case_b_id"]],),
        )
    }

    def fix_source(source: dict[str, Any]) -> None:
        engine_case = source["case_id"]
        doc = documents.get((engine_case, source["document_id"]))
        case = cases.get(engine_case)
        if doc is not None:
            line = one(
                ctx.conn,
                "SELECT page FROM document_lines WHERE document_id = %s AND line_no = %s",
                (doc["id"], source["line"]),
            )
            source["document_id"] = str(doc["id"])
            source["document_type"] = doc["doc_type"]
            if line is not None and line["page"] is not None:
                source["page"] = line["page"]
        if case is not None:
            source["case_id"] = str(case["id"])
            source["case_number"] = case["case_number"]

    for record in payload.get("records", []):
        record["entity_id"] = entities.get(record["entity_id"], record["entity_id"])
        fix_source(record["source"])
        record["case_id"] = (
            str(cases[record["case_id"]]["id"]) if record["case_id"] in cases else record["case_id"]
        )
    numbers = {engine: c["case_number"] for engine, c in cases.items()}
    for tier in payload.get("support", []):
        for item in tier.get("items", []):
            item["params"] = name_cases(item.get("params", {}), numbers)
            for source in item.get("sources", []):
                fix_source(source)
    for item in payload.get("against", []):
        item["params"] = name_cases(item.get("params", {}), numbers)
        for source in item.get("sources", []):
            fix_source(source)
    if "checks" in payload:
        record_cases = [str(r["case_id"]) for r in payload.get("records", [])]
        payload["checks"] = visible_checks(ctx, f, payload["checks"], record_cases)
        for check in payload["checks"]:
            for side in check["sides"]:
                for source in side["sources"]:
                    fix_source(source)
    payload["state"] = row["state"]
    payload["updated_at"] = iso(row["updated_at"])
    payload["history"] = [
        {
            "from": h["from_state"],
            "to": h["to_state"],
            "at": iso(h["at"]),
            "reason_code": h["reason_code"]
            if h["actor_kind"] == "ENGINE" and h["reason_code"] in ENGINE_REASON_CODES
            else None,
        }
        for h in overlay_history(ctx, row["link_id"])
    ]
    mask_payload(ctx, f, payload)
    return payload


# Checks whose outcome is a fact about one record (ruleset 1.2, engine spec section 7). For a
# viewer who cannot see that record's case (a grant holder, D43), such a check is left out unless
# its outcome is already shown by an item or a failed gate the viewer receives anyway.
SIDE_DEPENDENT_CHECKS = frozenset(
    {"OWNER_NAMES", "NAMES", "BANK", "DOB", "AGE", "GENDER", "RELATIVE_NAME", "LEGIBLE"}
)
# NAMES is never shown elsewhere, so a restricted viewer gets `could not compare` in its place:
# alike and different look the same to them, and the page never reads as a clean bill (D115).
HIDDEN_AS_NO_DATA = frozenset({"NAMES"})
SHOWN_ELSEWHERE = frozenset({"FOUND", "AGREE"})


def visible_checks(
    ctx: Ctx, f: LinkFacts, checks: list[dict[str, Any]], record_cases: list[str]
) -> list[dict[str, Any]]:
    """The checks a viewer may see (D43): a side whose record is in a case the viewer cannot
    view is removed, so no name, value or line of a hidden case is shown; a check whose outcome
    depends on that record is removed unless the outcome is FOUND or AGREE. `record_cases` are
    the API case ids of `records[0]` and `records[1]`; a record whose case is unknown counts as
    hidden."""
    facts = {end.case_id: end for end in (f.a, f.b)}
    seen = tuple(
        case in facts and ctx.me.can_view_case(case, facts[case].district_id)
        for case in record_cases
    )
    if len(seen) != 2:
        seen = (False, False)
    out = []
    for check in checks:
        depends = check["check"] in SIDE_DEPENDENT_CHECKS
        if not all(seen) and check["check"] in HIDDEN_AS_NO_DATA:
            code = check["check"]
            out.append(
                {
                    "check": code,
                    "outcome": "NO_DATA",
                    "template_key": f"match.check.{code.lower()}.no_data",
                    "sides": [],
                }
            )
            continue
        if not all(seen) and depends and check["outcome"] not in SHOWN_ELSEWHERE:
            continue
        sides = [side for side in check.get("sides", []) if seen[int(side["record"])]]
        out.append({**check, "sides": sides})
    return out


def needs_masking(ctx: Ctx, f: LinkFacts) -> bool:
    """A link's values are masked unless the caller may read the full values of every end."""
    if f.row["entity_type"] not in MASKED_LINK_TYPES:
        return False
    for end in (f.a, f.b):
        grant_far = f.via_grant and end.case_id == _far_case(ctx, f)
        if not has_full_values(ctx, end.case_id, end.district_id, via_grant=grant_far):
            return True
    return False


def _far_case(ctx: Ctx, f: LinkFacts) -> str | None:
    grant = one(
        ctx.conn,
        "SELECT g.far_case_id FROM access_grants g JOIN links l USING (link_id) "
        "WHERE g.holder_id = %s AND g.link_id = %s AND g.state = 'ACTIVE' "
        "AND g.expires_at > %s AND l.state = ANY(%s)",
        (
            uuid.UUID(ctx.me.user_id),
            f.row["link_id"],
            ctx.now(),
            sorted(VISIBLE_LINK_STATES),
        ),
    )
    return str(grant["far_case_id"]) if grant else None


def number_kind_in(text: str) -> str | None:
    """`phone` or `account` when free text holds a number the mask would hide, else None. One
    rule for masking and for refusing a text that must carry no personal data (TIR-125)."""
    if DIGITS_10.search(text):
        return "phone"
    if DIGITS_LONG.search(text):
        return "account"
    return None


def mask_text(text: str) -> str:
    text = DIGITS_10.sub(lambda m: mask_value("PHONE", m.group()), text)
    return DIGITS_LONG.sub(lambda m: mask_value("ACCOUNT", m.group()), text)


def _mask_params(value: Any) -> Any:
    if isinstance(value, str):
        return mask_text(value)
    if isinstance(value, list):
        return [_mask_params(v) for v in value]
    if isinstance(value, dict):
        return {k: _mask_params(v) for k, v in value.items()}
    return value


def mask_payload(ctx: Ctx, f: LinkFacts, payload: dict[str, Any]) -> bool:
    """Replace phone and account values in the places they appear (records, evidence params)
    when the caller may not see them in full. Returns True when anything was masked."""
    if not needs_masking(ctx, f):
        return False
    before = repr(payload)
    for record in payload.get("records", []):
        if f.row["entity_type"] in MASKED_TYPES:
            record["raw_text"] = mask_value(f.row["entity_type"], record["normalized"])
            record["normalized"] = mask_value(f.row["entity_type"], record["normalized"])
        else:
            record["raw_text"] = mask_text(record["raw_text"])
            record["normalized"] = mask_text(record["normalized"])
    for tier in payload.get("support", []):
        for item in tier.get("items", []):
            item["params"] = _mask_params(item.get("params", {}))
    for item in payload.get("against", []):
        item["params"] = _mask_params(item.get("params", {}))
    for check in payload.get("checks", []):
        for side in check["sides"]:
            side["values"] = _mask_params(side["values"])
    return repr(payload) != before


def main_reason(ctx: Ctx, f: LinkFacts, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    stored = f.row["explanation"]
    best: dict[str, Any] | None = None
    for tier in stored.get("support", []):
        for item in tier.get("items", []):
            if best is None or item["contribution"] > best["contribution"]:
                best = item
    if best is None:
        return {"template_key": "match.evidence.id_exact", "params": {}}
    params = copy.deepcopy(best.get("params", {}))
    if any(key in params for key in CASE_PARAMS):
        params = name_cases(params, end_case_numbers(ctx, f))
    reason: dict[str, Any] = {"template_key": best["template_key"], "params": params}
    if needs_masking(ctx, f):
        reason["params"] = _mask_params(reason["params"])
        reason["masked"] = True
    return reason


def link_summary(
    ctx: Ctx,
    f: LinkFacts,
    entities: dict[str, Row],
    summaries: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    row = f.row
    ends = []
    for entity_key, case_fact in ((row["entity_a_id"], f.a), (row["entity_b_id"], f.b)):
        e = entities[str(entity_key)]
        summary = (summaries or {}).get(str(entity_key)) or entity_summary(ctx, e)
        ends.append(
            {
                "entity": summary,
                "case": case_ref(case_row_for(ctx, case_fact.case_id), with_title=False),
            }
        )
    return {
        "link_id": f.link_id,
        "entity_type": row["entity_type"],
        "state": row["state"],
        "band": row["band"],
        "score": float(row["score"]),
        "ends": ends,
        "main_reason": main_reason(ctx, f),
        "updated_at": iso(row["updated_at"]),
    }


_CASE_CACHE_ATTR = "_case_rows"


def case_row_for(ctx: Ctx, case_id: str) -> Row:
    cache: dict[str, Row] = ctx.__dict__.setdefault(_CASE_CACHE_ATTR, {})
    if case_id not in cache:
        row = case_row(ctx, case_id)
        row = need(row)
        cache[case_id] = row
    return cache[case_id]


def link_summaries(ctx: Ctx, facts: Sequence[LinkFacts]) -> list[dict[str, Any]]:
    """LinkSummary for each ALLOW link, with end entities summarised for the caller."""
    ids = {k for f in facts for k in (f.row["entity_a_id"], f.row["entity_b_id"])}
    entities = entity_rows(ctx, ids)
    summaries = {
        str(r["id"]): s
        for r, s in zip(
            entities.values(), entity_summaries(ctx, list(entities.values())), strict=True
        )
    }
    return [link_summary(ctx, f, entities, summaries) for f in facts]


def decision_view(ctx: Ctx, f: LinkFacts) -> tuple[list[str], str | None]:
    actions = allowed_actions(ctx.me, f.row["state"], f.a, f.b, f.via_grant)
    if actions:
        return actions, None
    for action in ("CONFIRM", "UNDO", "REOPEN", "REJECT"):
        block = decision_block(ctx.me, action, f.a, f.b, f.via_grant)
        if block:
            return [], block
    return [], final_block(f.row["state"]) or "STATE_FINAL"


def actor_refs(ctx: Ctx, user_ids: Iterable[Any]) -> dict[str, dict[str, Any] | None]:
    """The `UserRef` of each deciding person the caller may know (access spec 4.2), else None.
    Read from the current user record in one query; writes no audit row."""
    ids = {u for u in user_ids if u}
    refs: dict[str, dict[str, Any] | None] = {str(u): None for u in ids}
    if not ids:
        return refs
    for u in many(
        ctx.conn,
        "SELECT id, display_name, role, district_id FROM users WHERE id = ANY(%s)",
        (list(ids),),
    ):
        district = str(u["district_id"]) if u["district_id"] else None
        if may_name_actor(ctx.me, str(u["id"]), u["role"], district):
            refs[str(u["id"])] = {
                "user_id": str(u["id"]),
                "display_name": u["display_name"],
                "role": u["role"],
            }
    return refs


def decision_reason(f: LinkFacts, h: Row) -> str | None:
    """The deciding officer's free text: never under a grant (one rule for history and queue)."""
    return None if f.via_grant else h["reason_text"]


def last_decision(f: LinkFacts, h: Row, actors: dict[str, dict[str, Any] | None]) -> dict[str, Any]:
    return {
        "to": h["to_state"],
        "at": iso(h["at"]),
        "actor": actors.get(str(h["actor_user_id"])) if h["actor_user_id"] else None,
        "reason_text": decision_reason(f, h),
    }


def link_detail(ctx: Ctx, f: LinkFacts) -> dict[str, Any]:
    summary = link_summaries(ctx, [f])[0]
    actions, block = decision_view(ctx, f)
    rows = overlay_history(ctx, f.row["link_id"])
    actors = {} if f.via_grant else actor_refs(ctx, (h["actor_user_id"] for h in rows))
    history = []
    for h in rows:
        entry: dict[str, Any] = {"from": h["from_state"], "to": h["to_state"], "at": iso(h["at"])}
        if f.via_grant:
            entry["reason_code"] = h["reason_code"]
        else:
            entry.update(
                actor_kind=h["actor_kind"],
                actor_user_id=str(h["actor_user_id"]) if h["actor_user_id"] else None,
                actor=actors.get(str(h["actor_user_id"])) if h["actor_user_id"] else None,
                reason_code=h["reason_code"],
                reason_text=decision_reason(f, h),
            )
        history.append(entry)
    return {
        **summary,
        "thresholds_version": f.row["thresholds_version"],
        "ruleset_version": f.row["ruleset_version"],
        "created_at": iso(f.row["created_at"]),
        "history": history,
        "allowed_actions": actions,
        "decision_block": block,
        "via_grant": f.via_grant,
    }


def hidden_or_404(
    ctx: Ctx, supplied: str, f: LinkFacts | None, resolved: str | None = None
) -> LinkFacts:
    """A link the caller may see in full, else the same 404 whatever the reason (R2)."""
    if f is None or f.access is not LinkAccess.ALLOW:
        raise ctx.not_found(supplied, resolved=resolved)
    return f


def one_link_facts(ctx: Ctx, link_id: str) -> LinkFacts | None:
    row = link_row(ctx, link_id)
    return link_facts(ctx, [row])[0] if row else None


def date_text(value: datetime | Any) -> str:
    return str(value)
