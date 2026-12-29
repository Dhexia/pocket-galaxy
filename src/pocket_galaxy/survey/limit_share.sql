-- A slice takes its share from the smallest pixel with 20 sources, from $level up to $coarsest.
-- A pixel has a limit magnitude when its brightest slice is above 50 % and another one is below.
WITH counts AS (
    SELECT level, healpix29 >> (2 * (29 - level)) AS pixel, slice, avg(known::INTEGER) AS share
    FROM sources, (SELECT unnest(range($coarsest, $level + 1)) AS level)
    GROUP BY level, pixel, slice
    HAVING count(*) >= 20
),

slices AS (
    SELECT finest.pixel, counts.slice, arg_max(counts.share, counts.level) AS share
    FROM (SELECT DISTINCT healpix29 >> (2 * (29 - $level)) AS pixel FROM sources) AS finest
    INNER JOIN counts ON counts.pixel = finest.pixel >> (2 * ($level - counts.level))
    GROUP BY finest.pixel, counts.slice
),

pixels AS (
    SELECT min_by(share, slice) AS brightest, min(share) AS lowest
    FROM slices
    GROUP BY pixel
)

SELECT count(*) FILTER (brightest >= 0.5 AND lowest < 0.5) / 4 ** ($level - $region_level)
FROM pixels;
