from math import hypot
from pathlib import Path

from pocket_galaxy.database import connect

DATA = Path(__file__).parents[1] / "data"
# One degree of sky around the Pleiades, field stars included, down to magnitude 15.
PLEIADES = DATA / "pleiades.parquet"
# Edge cases and their answers, that sources.test.ts gives to the rule of the map.
DISTANCES = DATA / "distances.parquet"
# In parsecs, from radio parallaxes, without Gaia: Melis et al. (2014), arxiv.org/abs/1408.6544
PUBLISHED, PUBLISHED_ERROR = 136.2, 1.2
# In mas/yr: Tarricq et al. (2022), as listed in table 1 of arxiv.org/abs/2408.05423
CLUSTER_MOTION = {"pmra": 19.96, "pmdec": -45.40}


def test_distance_of_the_pleiades() -> None:
    # The members share a motion on the sky. Choosing them by parallax would decide the result.
    with connect() as db:
        [(members, distance, parallax_error)] = db.execute(
            """
            SELECT
                count(*),
                distance(avg(parallax), avg(tentative_parallax_bias)),
                stddev(parallax) / sqrt(count(*))
            FROM read_parquet($file)
            WHERE
                (pmra - $pmra) ** 2 + (pmdec - $pmdec) ** 2 < 3 ** 2
                AND is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias)
            """,
            {"file": str(PLEIADES), **CLUSTER_MOTION},
        ).fetchall()
    # The derivative of 1000 / parallax is, in absolute value, distance ** 2 / 1000.
    error = distance**2 / 1000 * parallax_error

    assert members > 150
    # The figures of the README. Without the bias, the distance would be 136.5 parsecs.
    assert (round(distance, 1), round(error, 1)) == (135.4, 0.2)
    assert abs(distance - PUBLISHED) < 2 * hypot(error, PUBLISHED_ERROR)


def test_the_answers_given_to_the_map_are_those_of_the_rules() -> None:
    with connect() as db:
        [(cases, wrong)] = db.execute(
            """
            WITH answers AS (
                SELECT
                    name,
                    distance AS given,
                    step,
                    CASE
                        WHEN is_known(parallax_over_error, unreliable, bias)
                            THEN distance(parallax, bias)
                    END AS expected
                FROM read_parquet($file)
            )

            SELECT
                count(*),
                list(name) FILTER (
                    given IS DISTINCT FROM expected OR step IS DISTINCT FROM distance_step(expected)
                )
            FROM answers
            """,
            {"file": str(DISTANCES)},
        ).fetchall()

    assert cases > 0
    assert wrong is None
