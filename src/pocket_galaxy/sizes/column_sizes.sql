SELECT
    path_in_schema AS column_name,
    any_value(type) AS parquet_type,
    sum(row_group_num_rows)::BIGINT AS row_count,
    -- A missing statistic must not read as zero nulls.
    CASE WHEN count(stats_null_count) = count(*) THEN sum(stats_null_count)::BIGINT END AS null_count,
    sum(total_compressed_size)::BIGINT AS compressed_bytes,
    round(sum(total_compressed_size) / sum(row_group_num_rows), 3) AS bytes_per_row
FROM parquet_metadata($files)
GROUP BY path_in_schema
ORDER BY compressed_bytes DESC, column_name;
