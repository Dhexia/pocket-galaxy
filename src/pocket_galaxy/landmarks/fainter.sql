-- The sources of the tiles in some ranges of pixels. The steps become the units of the catalogue: a
-- distance takes the middle of its step of distance_step, in rules.sql.
SELECT DISTINCT
    pixel,
    magnitude / 10,
    color * $color_step,
    100 * 2 ** ((distance - 0.5) / 24)
FROM read_parquet($files)
JOIN (SELECT unnest($firsts) AS first, unnest($lasts) AS last)
    ON pixel BETWEEN first AND last
WHERE magnitude / 10 > $than;
