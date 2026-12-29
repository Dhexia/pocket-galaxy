PIVOT (
    SELECT healpix29 >> (2 * (29 - $level)) AS pixel, slice, known FROM sources
)
ON slice IN (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17)
USING count(*)::UINTEGER AS total, count_if(known)::UINTEGER AS known
GROUP BY pixel
ORDER BY pixel;
