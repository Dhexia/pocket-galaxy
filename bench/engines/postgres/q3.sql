-- In double precision: each engine rounds a product or a bound in single precision its own way.
SELECT healpix29 >> 46 AS pixel, count(*)
FROM sources
WHERE
    pmra::float8 * pmra::float8 + pmdec::float8 * pmdec::float8 > 2500
    AND ruwe::float8 < 1.4
GROUP BY pixel
