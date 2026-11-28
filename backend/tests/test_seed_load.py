"""load_seed gives each (user, case) assignment once, so the seed never makes duplicate changes."""

from pathlib import Path

from tracex_api.seed import load_seed

SEED_DIR = Path(__file__).resolve().parents[2] / "data-kit" / "seed"


def test_each_assignment_pair_once() -> None:
    _, _, pairs = load_seed(SEED_DIR)
    assert len(pairs) == len(set(pairs))
    # The seven pairs listed in both users.json and case_assignments.csv are still present.
    for pair in [
        ("asha", "C-101"),
        ("jatin", "C-201"),
        ("kiran", "C-301"),
        ("bharat", "C-101"),
        ("bharat", "C-102"),
        ("esha", "C-201"),
        ("gita", "C-301"),
    ]:
        assert pair in pairs


def test_order_is_stable(tmp_path: Path) -> None:
    for name in ("jurisdictions.json", "users.json", "case_assignments.csv"):
        (tmp_path / name).write_bytes((SEED_DIR / name).read_bytes())
    assert load_seed(tmp_path)[2] == load_seed(SEED_DIR)[2]
