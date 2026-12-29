-- Logarithms, base 10, of the temperature in kelvins and of the luminosity in the G band, Sun = 1.
SELECT
    (floor(log10(teff) / 0.004) + 0.5) * 0.004 AS log_temperature,
    (floor(0.4 * (
        $sun_magnitude + ag
        - absolute_magnitude(phot_g_mean_mag, distance(parallax, tentative_parallax_bias))
    ) / 0.025) + 0.5) * 0.025 AS log_luminosity,
    count(*) AS source_count
FROM read_parquet($files)
WHERE
    is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias)
    AND teff IS NOT NULL
    AND ag IS NOT NULL
GROUP BY log_temperature, log_luminosity
ORDER BY log_temperature, log_luminosity;
