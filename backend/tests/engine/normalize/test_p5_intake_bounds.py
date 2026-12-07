"""P5 architecture review D1 F5-F7: values the source does not state, and order-free rarity."""

import pytest

from tests.engine.support import note, notes_file
from tracex_engine.extract import CaseRecords, extract_case
from tracex_engine.normalize import name_similarity, normalize_phone


def in_note(text: str) -> CaseRecords:
    return extract_case("C-1", {"notes.txt": notes_file("C-1", {3: note(text)})})


@pytest.mark.parametrize("text", ["+9190001111", "+91 9000011", "+919000011111 5", "+929000011111"])
def test_f5_an_explicit_country_code_needs_the_whole_ten_digit_number(text: str) -> None:
    assert normalize_phone(text) is None


@pytest.mark.parametrize("text", ["+919000011111", "+91 90000 11111", "09000011111", "9000011111"])
def test_f5_complete_numbers_still_normalize(text: str) -> None:
    assert normalize_phone(text) == "9000011111"


def test_f5_a_number_after_another_country_code_is_not_extracted() -> None:
    records = in_note("Accused Ravi Kumar, mobile +92 9000011111.")

    assert records.identifiers == ()


def test_f5_an_indian_country_code_is_still_extracted() -> None:
    records = in_note("Accused Ravi Kumar, mobile +91 9000011111.")

    assert [i.normalized for i in records.identifiers] == ["9000011111"]


def test_f6_a_date_with_extra_digits_is_not_a_dob() -> None:
    (ravi,) = in_note("Accused Ravi Kumar, DOB 12 April 19900.").persons

    assert ravi.dob is None


def test_f6_a_complete_date_is_still_a_dob() -> None:
    (ravi,) = in_note("Accused Ravi Kumar, DOB 12 April 1990.").persons

    assert ravi.dob is not None and ravi.dob.normalized == "1990-04-12"


def test_f6_an_ifsc_with_extra_characters_is_not_recorded() -> None:
    records = in_note("Accused Ravi Kumar, a/c 123456789012 IFSC SYNB0000123X.")

    (account,) = records.identifiers
    assert account.ifsc is None


def test_f6_a_complete_ifsc_is_still_recorded() -> None:
    records = in_note("Accused Ravi Kumar, a/c 123456789012 (IFSC SYNB0000123).")

    (account,) = records.identifiers
    assert account.ifsc is not None and account.ifsc.normalized == "SYNB0000123"


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("sharma singh", "sharman singh"),
        ("anita sharma", "anita sharman"),
        ("rahul kumar", "rahul kumaar"),
    ],
)
def test_f7_name_strength_does_not_depend_on_argument_order(left: str, right: str) -> None:
    assert name_similarity(left, right) == name_similarity(right, left)


def test_f7_a_common_token_matched_to_a_non_common_one_is_not_rare() -> None:
    similarity = name_similarity("sharma singh", "sharman singh")

    assert similarity.rarity < 1
