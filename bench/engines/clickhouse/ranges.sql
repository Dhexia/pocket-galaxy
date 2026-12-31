-- The granules of 8,192 rows of the index on source_id.
SELECT min(source_id), max(source_id)
FROM sources
GROUP BY _part, intDiv(_part_offset, 8192);
