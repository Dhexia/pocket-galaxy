-- Colours are summed in thousandths of a magnitude: a sum of floats depends on the order of the rows.
SELECT
    _healpix_29 >> (2 * (29 - $level)) AS pixel,
    CASE
        WHEN is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias)
            THEN distance_layer(distance(parallax, tentative_parallax_bias))
        ELSE 15
    END::UTINYINT AS layer,
    count(*)::UINTEGER AS sources,
    count(bp_rp)::UINTEGER AS colored,
    coalesce(sum(round(1000 * bp_rp)::BIGINT), 0)::BIGINT AS color_sum
FROM read_parquet($file)
GROUP BY pixel, layer
ORDER BY pixel, layer;
