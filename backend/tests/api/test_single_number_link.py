"""T-004 and T-011 through the API: what a reader is told about a link made by one shared item.

T-004: one shared phone number is never a Strong match. The answer carries the score (at most 65,
below `high_min`), the failed gate, and the checks that ran, so the page can say what was
checked. T-011: a failed G5 names the record that was unclear.
"""

from typing import Any

from tests.api.conftest import World, case_notes, upload_case

NUMBER_ONLY = "Calls were made from 9100000001 on the night."
GIRISH = "Accused Girish Bhatt, mobile 9100000001."
UNCLEAR_CAR = "Vehicle MH12AB1234 was partly illegible."
READER = "meena"  # all-state SENIOR: sees every case, so no check is cut for access


def upload_and_match(world: World, case_number: str, line: str) -> None:
    upload_case(world.api, case_number, "Rivergate", case_notes(case_number, line))
    assert world.api.post("hari", "/matching/runs", {}).status_code == 202


def link_between(world: World, kind: str, case_a: str, case_b: str) -> dict[str, Any]:
    """The one link of `kind` whose two ends are in these two cases."""
    numbers = {case_a, case_b}
    found: list[dict[str, Any]] = [
        link
        for link in world.api.get(READER, "/links", limit=100).json()["items"]
        if link["entity_type"] == kind
        and {end["case"]["case_number"] for end in link["ends"]} == numbers
    ]
    assert len(found) == 1, (kind, numbers, found)
    return found[0]


def explanation(world: World, link: dict[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = world.api.get(READER, f"/links/{link['link_id']}/explanation").json()
    assert "code" not in body, body
    return body


def test_t004_one_shared_number_scores_65_and_waits_for_review(world: World) -> None:
    """The number is in C-101 and C-401, and C-401 names no user: not 100, not Strong."""
    upload_and_match(world, "C-401", NUMBER_ONLY)

    link = link_between(world, "PHONE", "C-101", "C-401")
    body = explanation(world, link)

    assert (link["score"], link["band"], link["state"]) == (65.0, "MEDIUM", "SUGGESTED")
    assert (body["score"], body["band"], body["state"]) == (65.0, "MEDIUM", "SUGGESTED")
    assert body["score"] < body["thresholds"]["high_min"]
    assert body["ruleset_version"] == "engine-matching/1.2"
    waiting = world.api.get(READER, "/review-queue", limit=100).json()["items"]
    assert link["link_id"] in {item["link_id"] for item in waiting}


def test_t004_the_answer_says_why_it_is_not_strong_and_what_was_checked(world: World) -> None:
    upload_and_match(world, "C-401", NUMBER_ONLY)

    body = explanation(world, link_between(world, "PHONE", "C-101", "C-401"))

    failed = [(g["gate"], g["template_key"]) for g in body["gates"]["failed"]]
    assert ("G3", "match.gate.id_single_signal") in failed
    assert body["gates"]["passed"] is False
    checks = {c["check"]: c for c in body["checks"]}
    assert set(checks) == {"OWNER_NAMES", "TRAP_IDENTIFIER", "LEGIBLE", "CLUSTER"}
    # "Nothing found against" is not enough: the page can show that the names were not there.
    assert checks["OWNER_NAMES"]["outcome"] == "NO_DATA"
    assert all(c["template_key"].startswith("match.check.") for c in body["checks"])
    assert all(c["outcome"] and isinstance(c["sides"], list) for c in body["checks"])


def test_t004_two_cases_that_name_the_same_user_are_strong_and_say_so(world: World) -> None:
    """The second signal lifts the same number: L-1 is 95, HIGH, with the names that agree."""
    link = next(
        item
        for item in world.api.get(READER, "/links", limit=100).json()["items"]
        if item["link_id"] == world.links["L-1"]
    )
    body = explanation(world, link)

    assert (link["score"], link["band"], link["state"]) == (95.0, "HIGH", "AUTO")
    assert body["gates"] == {"passed": True, "failed": []}
    [owners] = [c for c in body["checks"] if c["check"] == "OWNER_NAMES"]
    assert owners["outcome"] == "AGREE"
    assert [s["values"] for s in owners["sides"]] == [["irfan khan"], ["irfan khan"]]
    assert all(s["sources"] for s in owners["sides"])


def test_t004_a_recycled_number_shows_both_names_and_stays_at_65(world: World) -> None:
    """Different users of one number: the reader sees both names, and the score does not rise."""
    upload_and_match(world, "C-402", GIRISH)

    link = link_between(world, "PHONE", "C-101", "C-402")
    body = explanation(world, link)

    assert (body["score"], body["state"]) == (65.0, "SUGGESTED")
    [owners] = [c for c in body["checks"] if c["check"] == "OWNER_NAMES"]
    assert owners["outcome"] == "DIFFER"
    assert sorted(v for s in owners["sides"] for v in s["values"]) == [
        "girish bhatt",
        "irfan khan",
    ]
    assert ("G3", "match.gate.id_single_signal") in [
        (g["gate"], g["template_key"]) for g in body["gates"]["failed"]
    ]


def test_t004_the_list_and_the_explanation_agree_on_every_identifier_link(world: World) -> None:
    """No list row says more than the explanation behind it: same score, band and state."""
    upload_and_match(world, "C-401", NUMBER_ONLY)
    upload_and_match(world, "C-402", GIRISH)

    items = world.api.get(READER, "/links", limit=100).json()["items"]
    identifier_links = [i for i in items if i["entity_type"] in ("PHONE", "VEHICLE")]
    assert len(identifier_links) >= 6
    for link in identifier_links:
        body = explanation(world, link)
        assert (link["score"], link["band"], link["state"]) == (
            body["score"],
            body["band"],
            body["state"],
        ), link["link_id"]
        if link["state"] == "SUGGESTED":
            assert link["score"] <= 65.0, link["link_id"]  # an identifier alone never passes 65
            assert body["checks"], link["link_id"]


def test_t011_an_unclear_record_is_named_by_its_position(world: World) -> None:
    """The same vehicle in C-101 and C-402, written as unclear in C-402: G5 names that record."""
    upload_and_match(world, "C-402", UNCLEAR_CAR)

    link = link_between(world, "VEHICLE", "C-101", "C-402")
    body = explanation(world, link)

    [g5] = [g for g in body["gates"]["failed"] if g["gate"] == "G5"]
    assert g5["template_key"] == "match.gate.low_extraction"
    [index] = g5["records"]
    assert body["records"][index]["source"]["case_number"] == "C-402"
    assert body["records"][index]["extraction_confidence"] < 0.7
    assert body["records"][1 - index]["extraction_confidence"] >= 0.7
    [legible] = [c for c in body["checks"] if c["check"] == "LEGIBLE"]
    assert legible["outcome"] == "FOUND"
    assert [s["record"] for s in legible["sides"]] == [index]
    assert body["records"][0]["normalized"] == body["records"][1]["normalized"]  # same number
