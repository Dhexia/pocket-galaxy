-- The hash gives the same random order at each run.
SELECT * FROM read_parquet($files) ORDER BY hash(source_id);
