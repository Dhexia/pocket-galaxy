-- A smaller sample is part of a larger one. The rows stay in the order of the sky.
SELECT * FROM read_parquet($files) WHERE hash(source_id) % 100 < $percent;
