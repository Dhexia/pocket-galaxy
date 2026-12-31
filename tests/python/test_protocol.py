"""The plan of the measurements: what runs, in which order, and what each query looks for."""

from collections import Counter
from itertools import pairwise
from pathlib import Path

import duckdb
import pytest

from bench.runs import Case, draw_parameters, protocol
from bench.runs.protocol import SHARES
from bench.tables import Table


def runs(cases: list[Case]) -> int:
    return sum(len(case.runs) for case in cases)


def test_the_plan_is_that_of_the_protocol() -> None:
    first, lookups, btree, shares = (stage.cases for stage in protocol())

    assert Counter(case.series for case in first) == {
        "main": 675,
        "shuffled": 10,
        "docker": 5,
        "systemd": 5,
        "clients": 90,
    }
    assert runs(first) == 2 * 675 + 10 + 10 + 90
    assert runs(lookups + btree) == 130
    assert runs(shares) == 280
    cases = first + lookups + btree + shares
    assert len(set(cases)) == len(cases)


def test_no_run_sees_an_index_that_it_must_not_use() -> None:
    first, lookups, btree, shares = protocol()

    assert (first.index, lookups.index) == ("", "")
    assert not any(case.plan for case in first.cases + lookups.cases)
    assert (btree.index, {case.query for case in btree.cases}) == ("source_id", {"q2"})
    assert (shares.index, {case.query for case in shares.cases}) == ("phot_g_mean_mag", {"q6"})


@pytest.mark.parametrize("stage", range(4))
def test_the_order_is_random_and_always_the_same(stage: int) -> None:
    cases = protocol()[stage].cases

    assert cases == protocol()[stage].cases
    # In a sorted plan, two neighbours nearly always share their repetition or their engine.
    changes = sum(
        (before.engine, before.plan, before.repetition, before.memory, before.clients)
        != (after.engine, after.plan, after.repetition, after.memory, after.clients)
        for before, after in pairwise(cases)
    )
    assert changes > len(cases) * 0.8


def test_each_share_keeps_its_part_of_the_rows(tmp_path: Path) -> None:
    [file] = Table(5).files(tmp_path)
    rows = 1_000_000
    duckdb.execute(f"""
        COPY (
            SELECT k AS source_id, (3 + k / 1e5)::FLOAT AS phot_g_mean_mag
            FROM range({rows}) t(k)
        ) TO '{file}' (FORMAT parquet)
    """)

    parameters = draw_parameters(tmp_path)

    for share in SHARES:
        bound = parameters.of(Case("main", "duckdb", Table(5), 32, "q6", 1, share=share))
        [kept] = duckdb.execute(
            f"SELECT count(*) FROM '{file}' WHERE phot_g_mean_mag <= {bound}::FLOAT"
        ).fetchall()
        # Several magnitudes in single precision are equal: the bound keeps them all.
        assert kept[0] == pytest.approx(rows * share / 100, abs=5)


def test_the_clients_of_a_repetition_look_for_the_same_source(tmp_path: Path) -> None:
    [file] = Table(5).files(tmp_path)
    duckdb.execute(f"""
        COPY (SELECT k AS source_id, 12::FLOAT AS phot_g_mean_mag FROM range(1000) t(k))
        TO '{file}' (FORMAT parquet)
    """)
    parameters = draw_parameters(tmp_path)

    drawn = {
        repetition: {
            parameters.of(case)
            for stage in protocol()
            for case in stage.cases
            if (case.query, case.repetition) == ("q2", repetition)
        }
        for repetition in range(1, 6)
    }

    assert all(len(sources) == 1 for sources in drawn.values())
    assert len(set.union(*drawn.values())) == 5
