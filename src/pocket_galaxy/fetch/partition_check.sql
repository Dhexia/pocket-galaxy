SELECT
    count(*),
    count(*) FILTER (_healpix_29 < previous),
    count(*) FILTER (_healpix_29 >> (2 * (29 - $level)) IS DISTINCT FROM $number),
    -- For DuckDB, NaN is above every number: it would pass for a precise parallax.
    count(*) FILTER (phot_g_mean_mag IS NULL OR isnan(largest))
FROM (
    SELECT
        _healpix_29,
        phot_g_mean_mag,
        lag(_healpix_29) OVER (ORDER BY file_row_number) AS previous,
        greatest(
            parallax, parallax_over_error, tentative_parallax_bias, phot_g_mean_mag, bp_rp
        )::DOUBLE AS largest
    FROM read_parquet($file, file_row_number = true)
);
