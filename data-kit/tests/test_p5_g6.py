"""P5 review group G6 (D7 F1, F2, F3, F5, F6; R2 X7, X10): each test fails on the old code."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from datakit import generate
from datakit.generate import DEFAULT_SEED, build_world, generate_kit
from datakit.schemacheck import errors, load_schema
from datakit.scorer import ScoreInputError, score
from tests.scorer_helpers import edge_of_link, eid, perfect_result


@pytest.fixture(scope="module")
def perfect(gt: dict[str, Any]) -> dict[str, Any]:
    return perfect_result(gt)


def _wrong(report: dict[str, Any]) -> list[str]:
    return sorted(item["kind"] for item in report["wrong_links"])


# --- F1: groups name only entities a line mentions -------------------------------------------


@pytest.mark.parametrize("seed", [DEFAULT_SEED, 20260404])
def test_every_group_member_is_a_kept_entity_with_a_mention(seed: int) -> None:
    world = build_world("small", seed)
    for group in world.groups:
        for member in group["members"]:
            assert member in world.by_id, (group["group_id"], member)
            assert world.by_id[member].mentions


def test_the_scorer_reads_the_ground_truth_of_a_non_default_small_seed(tmp_path: Path) -> None:
    out = tmp_path / "kit"
    generate_kit("small", 20260404, out)
    gt = json.loads((out / "ground_truth.json").read_text("utf-8"))
    assert score(gt, perfect_result(gt))["ok"] is True


def test_a_group_naming_an_unresolved_entity_stops_generation() -> None:
    world = build_world("small", DEFAULT_SEED)
    world.groups.append(
        {"group_id": "G-X", "scope": "cross_case", "members": ["NZ-X"], "origin": "noise"}
    )
    with pytest.raises(ValueError, match="unresolved"):
        generate.check_groups(world)


# --- F2: integrity of every SAME_AS edge -----------------------------------------------------


def test_an_edge_between_entities_of_different_types_fails(
    gt: dict[str, Any], perfect: dict[str, Any]
) -> None:
    result = copy.deepcopy(perfect)
    person = next(e for e in result["entities"] if e["type"] == "PERSON")
    person_cases = {m["case_id"] for m in person["mentions"]}
    phone = next(
        e
        for e in result["entities"]
        if e["type"] == "PHONE" and {m["case_id"] for m in e["mentions"]}.isdisjoint(person_cases)
    )
    result["edges"].append(
        {
            "a": person["id"],
            "b": phone["id"],
            "state": "SUGGESTED",
            "band": "HIGH",
            "score": 90,
            "gates_failed": [],
            "evidence_kinds": ["ID_EXACT"],
            "sources": [],
        }
    )
    report = score(gt, result)
    assert report["ok"] is False
    assert "type_mismatch" in _wrong(report)


def test_an_auto_edge_with_a_failed_gate_fails_even_inside_a_noise_group(
    gt: dict[str, Any], perfect: dict[str, Any]
) -> None:
    result = copy.deepcopy(perfect)
    noise = next(
        e for e in result["edges"] if e["state"] == "AUTO" and e["evidence_kinds"] == ["ID_EXACT"]
    )
    noise["gates_failed"] = ["G5"]
    report = score(gt, result)
    assert report["ok"] is False
    assert "auto_gate_failed" in _wrong(report)


# --- F3: AC-13 has two phases ----------------------------------------------------------------


def test_before_the_harness_the_q1_q2_pair_must_already_be_auto(gt: dict[str, Any]) -> None:
    before = perfect_result(gt, harness=())
    assert score(gt, before)["ok"] is True
    assert edge_of_link(before, gt, "EL-FX13-Q1Q2")["state"] == "AUTO"
    missing = copy.deepcopy(before)
    link = next(x for x in gt["expected_links"] if x["id"] == "EL-FX13-Q1Q2")
    pair = {eid(link["a"]), eid(link["b"])}
    missing["edges"] = [e for e in missing["edges"] if {e["a"], e["b"]} != pair]
    report = score(gt, missing)
    assert report["ok"] is False
    assert "EL-FX13-Q1Q2" in {m["id"] for m in report["missed_links"]}


def test_after_the_harness_an_unconfirmed_q1_q2_pair_fails(
    gt: dict[str, Any], perfect: dict[str, Any]
) -> None:
    assert edge_of_link(perfect, gt, "EL-FX13-Q1Q2")["state"] == "CONFIRMED"
    assert score(gt, perfect)["ok"] is True
    ignored = copy.deepcopy(perfect)
    edge_of_link(ignored, gt, "EL-FX13-Q1Q2")["state"] = "AUTO"
    report = score(gt, ignored)
    assert report["ok"] is False
    failing = {ac for ac, row in report["per_ac"].items() if row["status"] == "fail"}
    assert "AC-13" in failing


# --- F5: a rerun never mixes datasets --------------------------------------------------------


def test_regenerating_one_batch_over_a_full_tree_leaves_no_files_of_the_other(
    tmp_path: Path,
) -> None:
    out = tmp_path / "kit"
    generate_kit("small", DEFAULT_SEED, out)
    assert (out / "batches" / "b02").exists()
    generate_kit("small", DEFAULT_SEED, out, batches=("b01",))
    assert not (out / "batches" / "b02").exists()
    manifest = json.loads((out / "manifest.json").read_text("utf-8"))
    listed = {e["path"] for e in manifest["files"]} | {"manifest.json"}
    on_disk = {p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file()}
    assert listed == on_disk


def test_a_failed_run_leaves_the_old_tree_and_no_staging_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    out = tmp_path / "kit"
    generate_kit("small", DEFAULT_SEED, out, batches=("b01",))
    before = (out / "manifest.json").read_bytes()

    def boom(*_args: Any, **_kwargs: Any) -> str:
        raise OSError("disk full")

    monkeypatch.setattr(generate, "render_doc", boom)
    with pytest.raises(OSError):
        generate_kit("small", DEFAULT_SEED + 1, out)
    assert (out / "manifest.json").read_bytes() == before
    assert [p.name for p in tmp_path.iterdir()] == ["kit"]


def test_a_directory_that_is_not_a_kit_tree_is_never_replaced(tmp_path: Path) -> None:
    other = tmp_path / "work"
    other.mkdir()
    (other / "notes.txt").write_text("keep me", encoding="utf-8")
    with pytest.raises(ValueError, match="not a data-kit output tree"):
        generate_kit("small", DEFAULT_SEED, other)
    assert (other / "notes.txt").read_text("utf-8") == "keep me"


# --- F6: inputs are checked against the published contracts ----------------------------------


def _entity_without_mentions(result: dict[str, Any]) -> dict[str, Any]:
    changed = copy.deepcopy(result)
    changed["entities"][0]["mentions"] = []
    return changed


def _nan_score(result: dict[str, Any]) -> dict[str, Any]:
    changed = copy.deepcopy(result)
    next(e for e in changed["edges"] if e["state"] == "SUGGESTED")["score"] = "NaN"
    return changed


def _text_line(result: dict[str, Any]) -> dict[str, Any]:
    changed = copy.deepcopy(result)
    changed["entities"][0]["mentions"][0]["line"] = "twelve"
    return changed


def _zero_line(result: dict[str, Any]) -> dict[str, Any]:
    changed = copy.deepcopy(result)
    changed["entities"][0]["mentions"][0]["line"] = 0
    return changed


@pytest.mark.parametrize("breaker", [_entity_without_mentions, _nan_score, _text_line, _zero_line])
def test_a_result_that_breaks_its_schema_is_an_input_error_with_a_path(
    gt: dict[str, Any], perfect: dict[str, Any], breaker: Any
) -> None:
    with pytest.raises(
        ScoreInputError, match=r"engine result breaks its contract: .*(entities|edges)\["
    ):
        score(gt, breaker(perfect))


def test_ground_truth_with_only_a_version_is_an_input_error() -> None:
    stub = {
        "schema_version": "data-kit-gt/1",
        "entities": [],
        "groups": [],
        "attributions": [],
        "expected_links": [],
        "expected_non_links": [],
        "scenarios": [],
    }
    empty = {
        "schema_version": "engine-result/1",
        "batches_loaded": ["b01"],
        "harness_applied": [],
        "entities": [],
        "edges": [],
    }
    with pytest.raises(ScoreInputError, match="ground truth breaks its contract"):
        score(stub, empty)


def test_the_stdlib_validator_agrees_with_jsonschema_on_both_documents(
    gt: dict[str, Any], perfect: dict[str, Any]
) -> None:
    for name, document in (
        ("engine_result.schema.json", perfect),
        ("engine_result.schema.json", _nan_score(perfect)),
        ("engine_result.schema.json", _zero_line(perfect)),
        ("engine_result.schema.json", _entity_without_mentions(perfect)),
        ("ground_truth.schema.json", gt),
    ):
        schema = load_schema(name)
        expected = Draft202012Validator(schema).is_valid(document)
        assert (not errors(document, schema, schema, "")) is expected, name
