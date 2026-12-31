from pathlib import Path
from typing import Any

import duckdb
import pytest
from fastapi.testclient import TestClient

from pocket_galaxy.api import Catalogue, create_app
from pocket_galaxy.fetch import Pixel
from pocket_galaxy.position import Position, centre, separation

# Beyond 2^53, where JavaScript rounds a number.
FIRST = 4_062_545_866_793_731_585
# The right ascension goes from 360 to 0 there.
MIDDLE = Position(0.05, 10)
LEVEL = 7


@pytest.fixture(scope="module")
def places() -> list[tuple[int, Position]]:
    """A pixel of level 29, and its position, for each pixel of level 7 within 3 degrees."""
    numbers = [(2 * number + 1) * 4 ** (29 - LEVEL) // 2 for number in range(12 * 4**LEVEL)]
    positions = [(number, centre(Pixel(29, number))) for number in numbers]
    return [place for place in positions if separation(place[1], MIDDLE) < 3]


@pytest.fixture(scope="module")
def rows(places: list[tuple[int, Position]], tmp_path_factory: pytest.TempPathFactory) -> Path:
    """The columns of the measurements. The k-th source has magnitude 20 - k / 100.

    One in three has no known distance, and one in five no proper motion.
    """
    folder = tmp_path_factory.mktemp("rows")
    with duckdb.connect() as db:
        db.execute(Path("bench/engines/duckdb/table.sql").read_text())
        db.executemany(
            """
            INSERT INTO sources
            SELECT
                $first + $k, $ra, $dec, $pixel, if($k % 3 = 0, 0.3, 4), if($k % 3 = 0, 2, 30),
                if($k % 5 = 0, NULL, $k), 0.3, 20 - $k / 100, 1.1, 1, NULL, NULL, $k % 3 <> 0
            """,
            [
                {"first": FIRST, "k": k, "pixel": pixel, **position._asdict()}
                for k, (pixel, position) in enumerate(places)
            ],
        )
        db.execute(f"COPY sources TO '{folder}/0.parquet' (FORMAT parquet)")
    return folder


@pytest.fixture
def client(rows: Path) -> TestClient:
    return TestClient(create_app(Catalogue(rows)))


def test_gives_a_source_with_its_known_distance(client: TestClient) -> None:
    answer = client.get(f"/sources/{FIRST + 1}")

    assert answer.status_code == 200
    source = answer.json()
    # As a number, it would lose its last digits in a browser.
    assert source["source_id"] == str(FIRST + 1)
    assert (source["parallax"], source["distance"]) == (4, 250)
    assert (source["phot_g_mean_mag"], source["pmra"], source["pmdec"]) == (19.99, 1, 0.3)
    assert source["ag"] is None


def test_gives_no_distance_when_it_is_not_known(client: TestClient) -> None:
    source = client.get(f"/sources/{FIRST + 3}").json()

    assert source["parallax"] == 0.3
    assert source["distance"] is None


def test_an_unknown_source_is_not_found(client: TestClient) -> None:
    assert client.get("/sources/1").status_code == 404


def test_a_filter_counts_every_match_and_gives_the_brightest(
    client: TestClient, places: list[tuple[int, Position]]
) -> None:
    answer = client.get("/sources", params={"where": ["pmra>50", "distance<300"], "limit": 2})

    expected = [k for k in range(51, len(places)) if k % 3 and k % 5]
    found = answer.json()
    assert found["matching"] == len(expected)
    assert [source["source_id"] for source in found["sources"]] == [
        str(FIRST + k) for k in expected[:-3:-1]
    ]


def test_a_bound_is_in_single_precision_like_its_column(
    client: TestClient, places: list[tuple[int, Position]]
) -> None:
    # Every colour is 1.1, which single precision stores a little above 1.1.
    for condition, expected in (("bp_rp<=1.1", len(places)), ("bp_rp>1.1", 0)):
        found = client.get("/sources", params={"where": condition}).json()
        assert found["matching"] == expected


@pytest.mark.parametrize("radius", [0.5, 2.2])
def test_a_cone_holds_the_sources_within_its_radius(
    client: TestClient, places: list[tuple[int, Position]], radius: float
) -> None:
    answer = client.get("/sources", params={**MIDDLE._asdict(), "radius": radius, "limit": 1000})

    expected = {
        str(FIRST + k)
        for k, (_, position) in enumerate(places)
        if separation(position, MIDDLE) <= radius
    }
    found = answer.json()
    assert {source["source_id"] for source in found["sources"]} == expected
    assert found["matching"] == len(expected) > 0
    assert {source["ra"] > 180 for source in found["sources"]} == {True, False}


@pytest.mark.parametrize(
    "parameters",
    [
        {"where": "colour>1"},
        {"where": "pmra"},
        {"where": "pmra=1"},
        {"where": "pmra>1 OR true"},
        {"where": "pmra>(SELECT 1)"},
        {"where": f"pmra<{10**50}"},
        {"were": "pmra>1"},
        {"ra": 10, "dec": 10},
        {"ra": 10, "dec": 91, "radius": 1},
        {"ra": 10, "dec": 10, "radius": 90},
        {"limit": 100_000},
    ],
)
def test_refuses_what_is_not_a_filter(
    client: TestClient, parameters: dict[str, str | float]
) -> None:
    assert client.get("/sources", params=parameters).status_code == 422


def test_refuses_a_request_beyond_the_limit(rows: Path) -> None:
    answer = TestClient(create_app(Catalogue(rows), at_once=0)).get("/sources")

    assert answer.status_code == 503
    assert answer.headers["Retry-After"] == "1"


def test_every_request_gives_its_turn_back(rows: Path) -> None:
    client = TestClient(create_app(Catalogue(rows), at_once=1))

    paths = ("/sources/1", "/sources?where=pmra", "/sources?limit=1", "/sources?limit=1")
    assert [client.get(path).status_code for path in paths] == [404, 422, 200, 200]


class SlowCatalogue(Catalogue):
    def source(self, source_id: int) -> dict[str, Any] | None:
        return self.rows("SELECT count(*) FROM range(1000000000000) WHERE range % 7 = 3", {})[0]


def test_a_query_that_lasts_too_long_is_stopped(rows: Path) -> None:
    client = TestClient(create_app(SlowCatalogue(rows, longest=0.1), at_once=1))

    assert client.get("/sources/1").status_code == 504
    # It gave its turn back, and the database still answers.
    assert client.get("/sources?limit=1").status_code == 200


def test_the_documentation_is_complete(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()

    for path, codes in (
        ("/sources", {"200", "422"}),
        ("/sources/{source_id}", {"200", "404", "422"}),
    ):
        operation = schema["paths"][path]["get"]
        assert operation["description"]
        assert set(operation["responses"]) == codes | {"503", "504"}
        assert all(parameter["description"] for parameter in operation["parameters"])
    # As a number, the page of the documentation would round it before it asks.
    [source_id] = schema["paths"]["/sources/{source_id}"]["get"]["parameters"]
    assert source_id["schema"]["type"] == "string"
    fields = schema["components"]["schemas"]["Source"]["properties"]
    assert [name for name, field in fields.items() if "description" not in field] == []


def test_the_address_alone_leads_to_the_documentation(client: TestClient) -> None:
    assert client.get("/").url.path == "/docs"


def test_a_query_reads_nothing_outside_its_folder(rows: Path) -> None:
    catalogue = Catalogue(rows)

    with pytest.raises(duckdb.PermissionException):
        catalogue.rows("SELECT * FROM read_text('/etc/hosts')", {})
    with pytest.raises(duckdb.InvalidInputException):
        catalogue.rows("SET memory_limit = '64GB'", {})


def test_an_empty_folder_is_refused_at_once(tmp_path: Path) -> None:
    with pytest.raises(duckdb.IOException):
        Catalogue(tmp_path)
