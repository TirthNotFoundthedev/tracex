"""P5 architecture review D1 F9 and the engine part of X6: logical CSV records, one line reader."""

from tracex_engine.extract import AttributionCode, extract_case
from tracex_engine.ingest import parse_bank, parse_cdr, split_lines

BANK_HEADER = (
    "txn_id,txn_date,account_no,ifsc,account_holder,direction,counterparty,narration,"
    "amount_inr,balance_inr"
)
CDR_HEADER = "call_id,start_time,duration_sec,calling_no,called_no,call_type,cell_id,tower_place"


def bank(*rows: str) -> str:
    return "\n".join([BANK_HEADER, *rows]) + "\n"


def test_f9_a_quoted_narration_with_a_line_break_is_one_record() -> None:
    text = bank(
        'T1,2024-01-05,123456789012,SYNB0000123,Ravi Kumar,DR,9000011111,"rent',
        'for January",500.00,1000.00',
        "T2,2024-01-06,123456789012,SYNB0000123,Ravi Kumar,CR,,salary,900.00,1900.00",
    )

    parsed = parse_bank("C-1", "bank.csv", text)

    assert parsed.errors == ()
    assert [r.source.line for r in parsed.rows] == [2, 4]
    assert parsed.rows[0].narration == "rent\nfor January"


def test_f9_an_unclosed_quote_is_reported_with_its_start_line_and_text() -> None:
    text = "\n".join(
        [
            CDR_HEADER,
            'K1,2024-01-05T10:00:00+05:30,60,9000011111,9000022222,VOICE,4001,"Kherapur',
        ]
    )

    parsed = parse_cdr("C-1", "cdr.csv", text)

    assert parsed.rows == ()
    [error] = parsed.errors
    assert error.source.line == 2
    assert error.raw_line.startswith("K1,")


def test_f9_a_row_after_a_bad_record_is_still_read() -> None:
    text = "\n".join(
        [
            CDR_HEADER,
            'K1,2024-01-05T10:00:00+05:30,60,9000011111,9000022222,VOICE,4001,"Ke"rapur"',
            "K2,2024-01-05T10:05:00+05:30,30,9000011111,9000033333,SMS,4001,Kherapur",
        ]
    )

    parsed = parse_cdr("C-1", "cdr.csv", text)

    assert [r.source.line for r in parsed.rows] == [3]
    assert [e.source.line for e in parsed.errors] == [2]


def test_x6_the_line_reader_splits_on_lf_crlf_and_cr_only() -> None:
    assert split_lines("a\r\nb\rc\nd\u2028e\u2029f\x85g\n") == [
        "a",
        "b",
        "c",
        "d\u2028e\u2029f\x85g",
    ]


def test_x6_a_unicode_line_separator_keeps_the_hedge_on_the_ownership_line() -> None:
    note = (
        "[2024-01-05] SI Rao: Number 9000011111 is used by Ravi Kumar.\u2028Possibly, not verified."
    )
    text = "SYNTHETIC DATA TRACEX-SYN/1 - NOT A REAL RECORD\n# Notes C-1\n" + note + "\n"

    records = extract_case("C-1", {"notes.txt": text})

    assert [a.code for a in records.attributions] == [AttributionCode.MENTIONED_WITH]
    assert records.errors == ()
