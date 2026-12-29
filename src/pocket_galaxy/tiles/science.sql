-- One row per pixel.
SELECT
    pixel,
    coalesce(COLUMNS('(\d+)_total'), 0)::UINTEGER AS 'total_\1',
    coalesce(COLUMNS('(\d+)_known'), 0)::UINTEGER AS 'known_\1'
FROM (
    PIVOT (
        SELECT
            pixel >> (2 * ($finest - $level)) AS pixel,
            format('{:02d}', slice) AS slice,
            total,
            known
        FROM read_parquet($files)
        WHERE pixel >> (2 * ($finest - $level + 6)) = $tile
    )
    ON slice IN (
        '00', '01', '02', '03', '04', '05', '06', '07', '08',
        '09', '10', '11', '12', '13', '14', '15', '16', '17'
    )
    USING sum(total) AS total, sum(known) AS known
    GROUP BY pixel
)
ORDER BY pixel;
