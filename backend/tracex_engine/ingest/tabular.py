"""CSV reading by logical record that keeps physical line numbers and reports bad records."""

import csv
import re
from collections.abc import Callable, Iterator, Sequence

from tracex_engine.ingest.records import ParseResult, RowError, SourceRef

_LINE_BREAK = re.compile(r"\r\n|\n|\r")


def split_lines(text: str) -> list[str]:
    """Physical lines of `text` (LF, CRLF or CR), without a trailing empty line."""
    text = text.removeprefix("﻿")
    lines = _LINE_BREAK.split(text)
    if lines and lines[-1] == "":
        lines.pop()
    return lines


def _logical_records(lines: list[str]) -> Iterator[tuple[int, str, list[str] | None]]:
    """Strict RFC 4180 records of `lines`: (first physical line, original text, cells or None).

    A quoted cell may span lines, so a record can cover several. `None` cells mark a record the
    CSV rules reject (a stray quote, a quote never closed); its text is every line it consumed.
    """
    consumed: list[str] = []

    def feed() -> Iterator[str]:
        for line in lines:
            consumed.append(line)
            yield line + "\n"

    reader = csv.reader(feed(), strict=True)
    next_line = 1
    while True:
        consumed.clear()
        try:
            cells: list[str] | None = next(reader)
        except StopIteration:
            return
        except csv.Error:
            cells = None
        yield next_line, "\n".join(consumed), cells
        next_line += len(consumed)


def parse_csv_rows[T](
    case_id: str,
    file: str,
    text: str,
    header: Sequence[str],
    build: Callable[[SourceRef, str, dict[str, str]], T | str],
) -> ParseResult[T]:
    """Parse `text` whose first record must be exactly `header`.

    Records follow RFC 4180 with strict quoting: a quoted cell may hold a line break. `build`
    returns the row, or a reason string when the row is invalid. Blank lines are not rows. A
    record that cannot be read becomes a `RowError` carrying the physical line it starts on and
    its original text; one bad record never stops the rest.
    """
    records = _logical_records(split_lines(text))
    first = SourceRef(case_id, file, 1)
    head = next(records, None)
    if head is None:
        return ParseResult((), (RowError(first, "", "file is empty, expected a header row"),))
    if head[2] != list(header):
        reason = f"header does not match the expected columns: {','.join(header)}"
        return ParseResult((), (RowError(first, head[1], reason),))

    rows: list[T] = []
    errors: list[RowError] = []
    for number, raw, cells in records:
        if not raw.strip():
            continue
        source = SourceRef(case_id, file, number)
        if cells is None:
            errors.append(RowError(source, raw, "record is not valid CSV"))
        elif len(cells) != len(header):
            errors.append(
                RowError(source, raw, f"expected {len(header)} columns, got {len(cells)}")
            )
        else:
            built = build(source, raw, dict(zip(header, cells, strict=True)))
            if isinstance(built, str):
                errors.append(RowError(source, raw, built))
            else:
                rows.append(built)
    return ParseResult(tuple(rows), tuple(errors))
