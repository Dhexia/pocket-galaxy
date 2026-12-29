-- parallax is in mas, hence the -10. A ratio above 10 also implies a positive parallax.
SELECT
    (floor(bp_rp / 0.02) + 0.5) * 0.02 AS color,
    (floor((phot_g_mean_mag + 5 * log10(parallax) - 10) / 0.05) + 0.5) * 0.05 AS magnitude,
    count(*) AS source_count
FROM read_parquet($files)
WHERE parallax_over_error > 10 AND bp_rp IS NOT NULL
GROUP BY color, magnitude
ORDER BY color, magnitude;
