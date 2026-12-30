-- Three row groups, as in the tiles of the densest fields: DuckDB starts another one after 122,880 rows.
COPY (
    SELECT i AS pixel, CASE WHEN i % 3 > 0 THEN i % 100 END::TINYINT AS color
    FROM range(5000) rows(i)
) TO 'tests/data/blocks.parquet' (
    FORMAT parquet, COMPRESSION zstd, PARQUET_VERSION v2, ROW_GROUP_SIZE 2048
);
