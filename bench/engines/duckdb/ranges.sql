-- The groups of 122,880 rows of which DuckDB keeps the lowest and the highest value.
SELECT min(source_id), max(source_id)
FROM sources
GROUP BY rowid // 122880;
