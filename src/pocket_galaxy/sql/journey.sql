-- One row per pixel. The mean colour is in steps of 0.05 mag, from -6 to 6.
SELECT
    tile_pixel AS pixel,
    coalesce(COLUMNS('(\d+)_sources'), 0)::UINTEGER AS 'sources_\1',
    COLUMNS('(\d+)_color') AS 'color_\1'
FROM (
    PIVOT (
        SELECT
            pixel >> (2 * ($finest - $level)) AS tile_pixel,
            format('{:02d}', layer) AS layer,
            sum(sources) AS sources,
            -- The CASE keeps a missing colour missing: least and greatest skip NULL.
            CASE
                WHEN sum(colored) > 0
                    THEN greatest(-120, least(120, round(sum(color_sum) / sum(colored) / 50)))
            END::TINYINT AS color
        FROM read_parquet($files)
        WHERE pixel >> (2 * ($finest - $level + 6)) = $tile
        GROUP BY ALL
    )
    ON layer IN (
        '00', '01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15'
    )
    USING sum(sources) AS sources, any_value(color) AS color
    GROUP BY tile_pixel
)
ORDER BY pixel;
