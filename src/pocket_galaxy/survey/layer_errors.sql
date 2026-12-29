-- One row per source with a known distance. The parallax and its error are in mas.
SELECT
    distance_layer(distance(parallax, tentative_parallax_bias)) AS layer,
    parallax - tentative_parallax_bias AS corrected_parallax,
    parallax / parallax_over_error AS error
FROM read_parquet($files)
WHERE
    healpix29 >> (2 * (29 - $level)) = $pixel
    AND is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias);
