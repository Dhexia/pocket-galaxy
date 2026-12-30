-- In double precision: each engine rounds a product or a bound in single precision its own way.
SELECT healpix29 >> 46 AS pixel, count(*)
FROM sources
WHERE
    pmra::DOUBLE * pmra::DOUBLE + pmdec::DOUBLE * pmdec::DOUBLE > 2500
    AND ruwe::DOUBLE < 1.4::DOUBLE
GROUP BY pixel;
