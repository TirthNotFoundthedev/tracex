import uuid
from types import SimpleNamespace
from typing import Any
from unittest.mock import Mock

from tracex_api.routers import admin


def test_stored_document_lines_match_engine_physical_lines(monkeypatch: Any) -> None:
    conn = Mock()
    document_id = uuid.uuid4()
    monkeypatch.setattr(admin, "one", Mock(side_effect=[None, {"id": document_id}]))
    state: Any = SimpleNamespace(settings=SimpleNamespace(max_upload_bytes=1000))

    result = admin._store_document(
        state,
        conn,
        str(uuid.uuid4()),
        uuid.uuid4(),
        "notes.txt",
        "\ufeffFirst\u2028still first\r\nSecond\n".encode(),
    )

    assert result is None
    lines = [
        call.args[1][1:]
        for call in conn.execute.call_args_list
        if "INSERT INTO document_lines" in call.args[0]
    ]
    assert lines == [(1, "First\u2028still first"), (2, "Second")]
