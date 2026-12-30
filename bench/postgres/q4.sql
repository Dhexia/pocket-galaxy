SELECT
    floor(bp_rp::float8 / 0.02)::integer AS color_bin,
    floor(
        (phot_g_mean_mag::float8 + 5 - 5 * log10(1000 / greatest(0.001, parallax::float8))) / 0.05
    )::integer AS magnitude_bin,
    count(*)
FROM sources
WHERE known AND bp_rp IS NOT NULL
GROUP BY color_bin, magnitude_bin
