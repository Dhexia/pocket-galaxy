-- One sample of the bright sources with a known distance. The last digits of a pixel change from one
-- to the next, so each sample covers the whole sky.
SELECT pixel, magnitude, color, distance
FROM read_parquet($files)
WHERE
    pixel % $samples = $sample
    AND magnitude <= 10 * $faintest
    AND distance IS NOT NULL
ORDER BY ALL;
