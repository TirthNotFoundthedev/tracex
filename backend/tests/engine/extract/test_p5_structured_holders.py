"""P5 architecture review D1 F8 and F10: one holder-type rule, and no person from a placeholder."""

import pytest

from tracex_engine.extract import AttributionCode, CaseRecords, extract_case

BANK_HEADER = (
    "txn_id,txn_date,account_no,ifsc,account_holder,direction,counterparty,narration,"
    "amount_inr,balance_inr"
)
SDR_HEADER = "msisdn,subscriber_name,relative_name,locality,district,activated_on"


def bank_file(holder: str) -> str:
    row = f"T1,2024-01-05,123456789012,SYNB0000123,{holder},DR,9000011111,rent,500.00,1000.00"
    return f"{BANK_HEADER}\n{row}\n"


def holders(holder: str) -> CaseRecords:
    return extract_case("C-1", {"bank.csv": bank_file(holder)})


@pytest.mark.parametrize("holder", ["Messrs Balaji", "मेसर्स बालाजी", "M/s Balaji", "M/S BALAJI"])
def test_f8_an_explicit_marker_makes_a_bank_holder_an_organisation(holder: str) -> None:
    records = holders(holder)

    assert records.persons == ()
    assert [o.normalized for o in records.orgs] != []


@pytest.mark.parametrize(
    "holder",
    ["Balaji Traders", "Sharma Enterprises", "Ramesh Co", "Pvt Ramesh Kumar", "Rakesh Company"],
)
def test_f8_an_ambiguous_bank_holder_stays_an_organisation(holder: str) -> None:
    records = holders(holder)

    assert records.persons == ()
    assert len(records.orgs) == 1


def test_f8_a_suffix_ending_still_makes_an_organisation() -> None:
    records = holders("SHREE BALAJI TRADERS")

    assert [o.normalized for o in records.orgs] == ["shree balaji"]


def test_f8_the_marker_is_not_part_of_the_normalized_name() -> None:
    records = holders("Messrs Shree Balaji")

    assert [o.normalized for o in records.orgs] == ["shree balaji"]


def sdr_file(subscriber: str) -> str:
    return f"{SDR_HEADER}\n9000011111,{subscriber},,Kherapur,Meerut,2020-01-01\n"


@pytest.mark.parametrize("subscriber", ["-", "N/A", "unknown", "."])
def test_f10_a_placeholder_subscriber_is_no_person_and_is_reported(subscriber: str) -> None:
    records = extract_case("C-1", {"sdr.csv": sdr_file(subscriber)})

    assert records.persons == ()
    assert [a for a in records.attributions if a.code is AttributionCode.REGISTERED_TO] == []
    assert [i.normalized for i in records.identifiers] == ["9000011111"]
    assert [e.source.line for e in records.errors] == [2]


def test_f10_a_real_subscriber_is_still_registered() -> None:
    records = extract_case("C-1", {"sdr.csv": sdr_file("Ravi Kumar")})

    assert [p.normalized for p in records.persons] == ["ravi kumar"]
    assert records.errors == ()
