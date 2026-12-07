"""D3 F11: a missing or bad line range must not decide the answer before visibility does."""

import uuid

from tests.api.conftest import World
from tests.api.test_access import doc_id


def test_f11_unknown_and_hidden_documents_answer_404_whatever_the_range(world: World) -> None:
    api = world.api
    hidden = doc_id(api, "C-301")
    for document in (str(uuid.uuid4()), hidden):
        for params in ({}, {"line_from": 0, "line_to": 1}, {"line_from": "x"}):
            response = api.get("asha", f"/documents/{document}/lines", **params)
            assert response.status_code == 404, (document, params, response.text)
    assert len(api.audit_rows("ACCESS_DENIED")) >= 1


def test_f11_a_visible_document_still_validates_the_range(world: World) -> None:
    api = world.api
    own = doc_id(api, "C-101")
    for params, code in (
        ({}, "missing"),
        ({"line_from": 1}, "missing"),
        ({"line_from": "x", "line_to": 2}, "int_parsing"),
        ({"line_from": 0, "line_to": 2}, "greater_than_equal"),
        ({"line_from": 5, "line_to": 2}, "out_of_range"),
    ):
        response = api.get("asha", f"/documents/{own}/lines", **params)
        assert response.status_code == 422, (params, response.text)
        assert response.json()["field_errors"][0]["code"] == code
    assert api.get("asha", f"/documents/{own}/lines", line_from=1, line_to=3).status_code == 200
