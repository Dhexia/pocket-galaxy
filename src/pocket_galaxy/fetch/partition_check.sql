SELECT
    count(*),
    count(*) FILTER (_healpix_29 < previous),
    count(*) FILTER (_healpix_29 >> (2 * (29 - $level)) IS DISTINCT FROM $number)
FROM (
    SELECT _healpix_29, lag(_healpix_29) OVER (ORDER BY file_row_number) AS previous
    FROM read_parquet($file, file_row_number = true)
);
