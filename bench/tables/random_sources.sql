-- Drawn by their hash, among the sources that every sample holds.
SELECT source_id FROM read_parquet($files) WHERE hash(source_id) % 100 < 5
ORDER BY hash(source_id) LIMIT $count;
