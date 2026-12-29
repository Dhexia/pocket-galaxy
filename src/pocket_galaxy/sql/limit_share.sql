-- A pixel has a limit magnitude when its brightest usable slice is above 50 % and another one is below.
WITH slices AS (
    SELECT healpix29 >> (2 * (29 - $level)) AS pixel, slice, avg(known::INTEGER) AS share
    FROM sources
    GROUP BY pixel, slice
    HAVING count(*) >= 20
),

pixels AS (
    SELECT min_by(share, slice) AS brightest, min(share) AS lowest
    FROM slices
    GROUP BY pixel
)

SELECT count(*) FILTER (brightest >= 0.5 AND lowest < 0.5) / 4 ** ($level - $region_level)
FROM pixels;
