PIVOT (
    SELECT healpix29 >> (2 * (29 - $level)) AS pixel, layer, bp_rp FROM sources
)
ON layer IN (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15)
USING
    count(*)::UINTEGER AS sources,
    round(greatest(-6, least(6, avg(bp_rp))) / 0.05)::TINYINT AS color
GROUP BY pixel
ORDER BY pixel;
