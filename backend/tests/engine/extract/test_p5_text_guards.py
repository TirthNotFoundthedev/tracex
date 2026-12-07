"""P5 architecture review D1 F1-F4: wording and scope guards in free-text extraction.

Each case failed on main. The safe side wins: when the text is uncertain the extractor gives
less (a hedged mention, or a fact left unbound), never an ownership the text does not state.
"""

import pytest

from tests.engine.support import note, notes_file
from tracex_engine.extract import AttributionCode, CaseRecords, extract_case

PHONE = "9000011111"


def in_note(text: str) -> CaseRecords:
    return extract_case("C-1", {"notes.txt": notes_file("C-1", {3: note(text)})})


def owners(records: CaseRecords) -> set[str]:
    return {a.holder.normalized for a in records.attributions if a.code is AttributionCode.OWNS}


@pytest.mark.parametrize(
    "text",
    [
        f"Number {PHONE} is used by Ravi Kumar and/or Anita Roy.",
        f"Number {PHONE} is used by Ravi Kumar and his brother.",
        f"Number {PHONE} is used by Ravi Kumar & others.",
    ],
)
def test_f1_an_unparsed_list_continuation_is_never_ownership(text: str) -> None:
    records = in_note(text)

    assert owners(records) == set()
    assert records.attributions
    assert all(a.hedged for a in records.attributions)


def test_f1_a_closed_list_still_owns() -> None:
    records = in_note(f"Number {PHONE} is used by Ravi Kumar and Anita Roy.")

    assert owners(records) == {"ravi kumar", "anita roy"}


@pytest.mark.parametrize(
    "text",
    [
        f"Accused Ravi Kumar, mobile {PHONE}. Not his.",
        f"Accused Ravi Kumar, mobile {PHONE}. He denies it.",
        f"Not his. Accused Ravi Kumar, mobile {PHONE}.",
    ],
)
def test_f2_a_correction_fragment_on_the_note_line_denies_the_ownership(text: str) -> None:
    assert owners(in_note(text)) == set()


def test_f2_a_note_with_no_correction_still_owns() -> None:
    assert owners(in_note(f"Accused Ravi Kumar, mobile {PHONE}.")) == {"ravi kumar"}


def test_f3_an_organisation_is_not_the_antecedent_of_his_number() -> None:
    records = in_note(f"M/s Balaji Traders. His number is {PHONE}.")

    assert owners(records) == set()


def test_f3_two_holders_with_one_matching_gender_is_not_a_sole_antecedent() -> None:
    records = in_note(
        f"Accused Ravi Kumar male and accused Anita Roy female were present. His number is {PHONE}."
    )

    assert owners(records) == set()


def test_f3_a_single_person_antecedent_still_owns() -> None:
    assert owners(in_note(f"Accused Ravi Kumar was present. His number is {PHONE}.")) == {
        "ravi kumar"
    }


def test_f4_facts_after_another_clause_are_not_the_names_facts() -> None:
    records = in_note("Accused Ravi Kumar met an unknown male, aged 52, DOB 12 April 1990.")
    (ravi,) = records.persons

    assert (ravi.age, ravi.dob, ravi.gender) == (None, None, None)


def test_f4_facts_written_right_after_the_name_still_bind() -> None:
    records = in_note(f"Accused Ravi Kumar, aged 52, male, mobile {PHONE}, DOB 12 April 1990.")
    (ravi,) = records.persons

    assert ravi.age is not None and ravi.age.normalized == "52"
    assert ravi.gender is not None and ravi.gender.normalized == "male"
    assert ravi.dob is not None and ravi.dob.normalized == "1990-04-12"
