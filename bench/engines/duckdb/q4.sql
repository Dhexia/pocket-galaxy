SELECT
    floor(bp_rp::DOUBLE / 0.02::DOUBLE)::INTEGER AS color_bin,
    floor(
        (phot_g_mean_mag::DOUBLE + 5 - 5 * log10(1000 / greatest(0.001::DOUBLE, parallax::DOUBLE)))
        / 0.05::DOUBLE
    )::INTEGER AS magnitude_bin,
    count(*)
FROM sources
WHERE known AND bp_rp IS NOT NULL
GROUP BY color_bin, magnitude_bin;
