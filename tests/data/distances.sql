-- The edge cases of a known distance, with the answers of rules.sql: the map has the same rules, in sources.ts
-- and tiles.ts.
COPY (
    SELECT
        name,
        parallax::DOUBLE AS parallax,
        parallax_over_error::FLOAT AS parallax_over_error,
        bias::DOUBLE AS bias,
        unreliable,
        CASE
            WHEN is_known(parallax_over_error::FLOAT, unreliable, bias)
                THEN distance(parallax::DOUBLE, bias::DOUBLE)
        END AS distance,
        distance_step(distance)::SMALLINT AS step
    FROM (
        VALUES
        ('next to the Sun', 500, 5000, -0.04, false),
        ('near', 10, 500, -0.04, false),
        ('far, where the bias counts', 0.21, 12, -0.046, false),
        ('just above the threshold', 1.3, 10.000001, -0.04, false),
        ('at the threshold', 1.3, 10, -0.04, false),
        ('just below the threshold', 1.3, 9.999999, -0.04, false),
        ('negative parallax', -3.2, -24, -0.04, false),
        ('null parallax', 0, 0, -0.04, false),
        ('no parallax', NULL, NULL, NULL, NULL),
        ('parallax below its bias', 0.02, 11, 0.03, false),
        ('no bias', 5, 100, NULL, false),
        ('unreliable', 5, 100, -0.04, true),
        ('no word on its reliability', 5, 100, -0.04, NULL)
    ) cases(name, parallax, parallax_over_error, bias, unreliable)
) TO 'tests/data/distances.parquet' (FORMAT parquet, COMPRESSION zstd);
