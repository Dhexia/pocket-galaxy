SELECT
    toInt32(floor(toFloat64(bp_rp) / 0.02)) AS color_bin,
    toInt32(floor(
        (toFloat64(phot_g_mean_mag) + 5 - 5 * log10(1000 / greatest(0.001, toFloat64(parallax))))
        / 0.05
    )) AS magnitude_bin,
    count(*)
FROM sources
WHERE known AND bp_rp IS NOT NULL
GROUP BY color_bin, magnitude_bin;
