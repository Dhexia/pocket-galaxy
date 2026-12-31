-- The sources bright enough to be drawn one by one, in the order of the sky. Magnitudes are in
-- tenths, and colours in steps of 0.05 mag as in the pixels.
SELECT
    _healpix_29 >> (2 * (29 - $level)) AS pixel,
    round(10 * phot_g_mean_mag)::UTINYINT AS magnitude,
    -- The CASE keeps a missing colour missing: least and greatest skip NULL.
    CASE
        WHEN bp_rp IS NOT NULL THEN greatest(-120, least(120, round(bp_rp / 0.05)))
    END::TINYINT AS color,
    CASE
        WHEN is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias)
            THEN distance_step(distance(parallax, tentative_parallax_bias))
    END::SMALLINT AS distance
FROM read_parquet($file)
WHERE phot_g_mean_mag < $faintest
ORDER BY ALL;
