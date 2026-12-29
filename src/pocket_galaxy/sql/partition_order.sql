SELECT
    count(*),
    count(*) FILTER (_healpix_29 < previous),
    count(*) FILTER (_healpix_29 <> healpix29)
FROM (
    SELECT _healpix_29, healpix29, lag(_healpix_29) OVER (ORDER BY file_row_number) AS previous
    FROM read_parquet($file, file_row_number = true)
);
