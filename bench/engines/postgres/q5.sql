SELECT
    healpix29 >> 46 AS pixel,
    CASE
        WHEN phot_g_mean_mag < 11 THEN 0
        WHEN phot_g_mean_mag < 13 THEN 1
        ELSE least(17, 2 + floor((phot_g_mean_mag::float8 - 13) * 2))::integer
    END AS slice,
    count(*),
    count(*) FILTER (WHERE known)
FROM sources
GROUP BY pixel, slice
