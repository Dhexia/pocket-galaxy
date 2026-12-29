WITH sources AS (
    SELECT
        bp_rp - if($dust_corrected, ebpminrp, 0) AS color,
        absolute_magnitude(phot_g_mean_mag, distance(parallax, tentative_parallax_bias))
        - if($dust_corrected, ag, 0) AS magnitude
    FROM read_parquet($files)
    WHERE
        is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias)
        AND ($max_ruwe IS NULL OR ruwe < $max_ruwe)
)
SELECT
    (floor(color / 0.02) + 0.5) * 0.02 AS color_bin,
    (floor(magnitude / 0.05) + 0.5) * 0.05 AS magnitude_bin,
    count(*) AS source_count
FROM sources
WHERE color IS NOT NULL AND magnitude IS NOT NULL
GROUP BY color_bin, magnitude_bin
ORDER BY color_bin, magnitude_bin;
