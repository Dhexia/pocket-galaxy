SELECT
    count(*),
    count(*) FILTER (healpix29 < previous),
    -- NaN is above every number for DuckDB and PostgreSQL, and above none for ClickHouse.
    count(*) FILTER (isnan(largest))
FROM (
    SELECT
        healpix29,
        lag(healpix29) OVER (ORDER BY file_row_number) AS previous,
        greatest(
            ra, dec, parallax, parallax_over_error, pmra, pmdec, phot_g_mean_mag, bp_rp, ruwe, ag,
            ebpminrp
        )::DOUBLE AS largest
    FROM read_parquet($file, file_row_number = true)
);
