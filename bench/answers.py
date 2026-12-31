"""The answers of the engines, in CSV: what they must agree on, whatever their way to write it."""

from collections.abc import Iterator
from decimal import Decimal
from hashlib import blake2b
from io import BytesIO

WORDS = {"": "", "\\N": "", "t": "t", "true": "t", "f": "f", "false": "f"}


def value(text: str) -> str:
    return WORDS[text] if text in WORDS else format(Decimal(text).normalize(), "f")


def rows(answer: bytes) -> Iterator[tuple[str, ...]]:
    """One row at a time: as Python objects, those of Q5 would weigh hundreds of megabytes."""
    for line in BytesIO(answer):
        yield tuple(value(text) for text in line.decode().rstrip("\n").replace('"', "").split(","))


def count_rows(answers: list[bytes]) -> int:
    return sum(answer.count(b"\n") for answer in answers)


def digest(answers: list[bytes]) -> int:
    """The same number for the same rows: a sum of hashes does not depend on their order."""
    total = 0
    for number, answer in enumerate(answers):
        for row in rows(answer):
            line = ",".join((str(number), *row)).encode()
            total += int.from_bytes(blake2b(line, digest_size=8).digest())
    return total % 2**64
