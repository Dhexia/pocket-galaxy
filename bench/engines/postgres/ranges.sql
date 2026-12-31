-- The 128 pages of one entry of the BRIN index.
SELECT min(source_id), max(source_id)
FROM sources
GROUP BY tid_block(ctid) / 128
