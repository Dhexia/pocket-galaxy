SELECT
    _healpix_29,
    phot_g_mean_mag::REAL AS magnitude,
    bp_rp::REAL AS color,
    CASE
        WHEN is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias)
            THEN distance(parallax, tentative_parallax_bias)
    END::REAL AS distance
FROM read_parquet($file)
ORDER BY magnitude, _healpix_29
LIMIT 10000;
