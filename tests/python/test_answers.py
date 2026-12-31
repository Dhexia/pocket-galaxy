"""Two engines that give the same rows have the same digest, however they write them."""

import tracemalloc

import pytest

from bench.answers import count_rows, digest

ANSWER = b"1,0.5,t,\n2,30,f,7\n"


@pytest.mark.parametrize(
    "same",
    [
        b"2,30,f,7\n1,0.5,t,\n",
        b'"1",5e-1,true,\\N\n2,30.0,false,7\n',
    ],
    ids=["another order", "another way to write"],
)
def test_the_same_rows_have_the_same_digest(same: bytes) -> None:
    assert digest([same]) == digest([ANSWER])


@pytest.mark.parametrize(
    "other",
    [
        [b"1,0.5,t,\n2,30,f,8\n"],
        [b"1,0.5,t,\n"],
        [ANSWER + b"1,0.5,t,\n"],
        [b"1,0.5,t,\n", b"2,30,f,7\n"],
    ],
    ids=["a value", "a row less", "a row twice", "the same rows in two answers"],
)
def test_other_rows_have_another_digest(other: list[bytes]) -> None:
    assert digest(other) != digest([ANSWER])


def test_counts_the_rows_of_every_answer() -> None:
    assert count_rows([ANSWER, b"3,1,t,\n", b""]) == 3


def test_a_digest_takes_no_memory_from_the_engine() -> None:
    """DuckDB shares its limit with its client, which already holds the answer."""
    answer = b"".join(b"%d,17,4000,97\n" % pixel for pixel in range(100_000))
    tracemalloc.start()

    digest([answer])

    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    assert peak < len(answer) / 10
