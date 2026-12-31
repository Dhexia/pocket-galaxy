-- The columns that the map reads in a file of ESA, for the real sources of pleiades.parquet, in the same order.
-- That extract has no colour: this one is made up, and missing for a source in ten.
COPY (
    SELECT
        source_id,
        ra,
        dec,
        phot_g_mean_mag,
        CASE
            WHEN row_number() OVER (ORDER BY source_id) % 10 > 0 THEN 0.3 * (phot_g_mean_mag - 6)
        END::FLOAT AS bp_rp,
        parallax,
        parallax_over_error,
        tentative_parallax_bias,
        unreliable_astrometry
    FROM 'tests/data/pleiades.parquet'
    ORDER BY source_id
) TO 'tests/data/esa.parquet' (
    FORMAT parquet,
    COMPRESSION zstd,
    KV_METADATA {release: 'Gaia DR4, but bp_rp', credit: 'ESA/Gaia/DPAC', licence: 'CC BY-NC 3.0 IGO'}
);
