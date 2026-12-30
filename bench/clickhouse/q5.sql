SELECT
    bitShiftRight(healpix29, 46) AS pixel,
    CASE
        WHEN phot_g_mean_mag < 11 THEN 0
        WHEN phot_g_mean_mag < 13 THEN 1
        ELSE toInt32(least(17, 2 + floor((toFloat64(phot_g_mean_mag) - 13) * 2)))
    END AS slice,
    count(*),
    countIf(known)
FROM sources
GROUP BY pixel, slice;
