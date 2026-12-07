"""D104: an approve response never gets cached, whatever the kind of change (TIR-132)."""

from tests.api.conftest import World
from tests.api.test_assignment_noop import body
from tests.api.test_change_allowlist import Ids


def test_a_change_that_issues_no_setup_code_is_still_no_store(world: World) -> None:
    api = world.api
    ids = Ids(api)
    add = api.post("hari", "/pending-changes", body(ids, "isha", "C-101", "ASSIGNMENT_ADD"))
    assert add.status_code == 201, add.text
    change_id = add.json()["change_id"]
    shown = api.get("meena", f"/pending-changes/{change_id}").json()
    done = api.post(
        "meena", f"/pending-changes/{change_id}/approve", {"change_hash": shown["change_hash"]}
    )
    assert done.status_code == 200, done.text
    assert "setup" not in done.json()
    assert done.headers["Cache-Control"] == "no-store"
