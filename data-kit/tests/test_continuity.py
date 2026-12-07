"""D7 X7, X10: two snapshots of one store must agree on what an entity id means."""

from __future__ import annotations

import copy
from typing import Any

import pytest

from datakit.continuity import check_continuity
from datakit.scorer import ScoreInputError
from tests.scorer_helpers import eid, perfect_result


@pytest.fixture(scope="module")
def snapshots(gt: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    return perfect_result(gt, batches=("b01",), harness=()), perfect_result(gt, harness=())


def test_a_flawless_pair_of_snapshots_is_continuous(
    snapshots: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    assert check_continuity(*snapshots) == []


def test_an_id_that_moves_to_another_entity_is_reported_though_each_snapshot_scores(
    gt: dict[str, Any], snapshots: tuple[dict[str, Any], dict[str, Any]]
) -> None:
    first, second = snapshots
    b01 = [e for e in gt["entities"] if e["batch"] == "b01" and e["type"] == "PHONE"]
    one, two = b01[0], b01[1]
    moved = copy.deepcopy(second)
    by_id = {e["id"]: e for e in moved["entities"]}
    left, right = by_id[eid(one["gt_id"])], by_id[eid(two["gt_id"])]
    for key in ("type", "normalized", "mentions"):
        left[key], right[key] = right[key], left[key]
    kinds = {v["kind"] for v in check_continuity(first, moved)}
    assert "entity_reassigned" in kinds


def test_a_lost_mention_and_a_lost_edge_are_reported(
    snapshots: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    first, second = snapshots
    kept = first["entities"][0]["id"]
    shrunk = copy.deepcopy(second)
    entity = next(e for e in shrunk["entities"] if e["id"] == kept)
    entity["mentions"] = [{**entity["mentions"][0], "line": 9999}]
    pair = {first["edges"][0]["a"], first["edges"][0]["b"]}
    shrunk["edges"] = [e for e in shrunk["edges"] if {e["a"], e["b"]} != pair]
    kinds = {v["kind"] for v in check_continuity(first, shrunk)}
    assert {"mentions_lost", "edge_lost"} <= kinds


def test_fewer_batches_in_the_later_result_is_an_input_error(
    snapshots: tuple[dict[str, Any], dict[str, Any]],
) -> None:
    first, second = snapshots
    with pytest.raises(ScoreInputError):
        check_continuity(second, first)
