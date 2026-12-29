SELECT regexp_replace(path, '^\./', '') AS path, bytes
FROM read_csv(
    $source,
    delim = '\t',
    header = false,
    columns = {'path': 'VARCHAR', 'bytes': 'BIGINT'}
)
ORDER BY path;
