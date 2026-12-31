-- In double precision: each engine rounds a product or a bound in single precision its own way.
SELECT bitShiftRight(healpix29, 46) AS pixel, count(*)
FROM sources
WHERE
    toFloat64(pmra) * toFloat64(pmra) + toFloat64(pmdec) * toFloat64(pmdec) > 2500
    AND toFloat64(ruwe) < 1.4
GROUP BY pixel;
