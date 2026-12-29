SELECT _healpix_29, magnitude, color, distance
FROM read_parquet($files)
ORDER BY magnitude, _healpix_29
LIMIT 10000;
