-- One row per source. The whole pixel number costs nothing: the file only holds the gaps.
SELECT pixel, magnitude, color, distance
FROM read_parquet($files)
WHERE pixel >> (2 * ($level - $tile_level)) = $tile
ORDER BY ALL;
