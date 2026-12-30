-- One degree around the centre of the Pleiades given in table 1 of arxiv.org/abs/2408.05423
COPY (
    SELECT
        source_id,
        ra,
        dec,
        pmra,
        pmdec,
        parallax,
        parallax_over_error,
        tentative_parallax_bias,
        unreliable_astrometry,
        phot_g_mean_mag
    FROM 'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=2/Dir=0/Npix=1.parquet'
    WHERE
        ((ra - 56.74) * cos(radians(24.09))) ** 2 + (dec - 24.09) ** 2 < 1
        AND phot_g_mean_mag < 15
    ORDER BY source_id
) TO 'tests/data/pleiades.parquet' (
    FORMAT parquet,
    COMPRESSION zstd,
    KV_METADATA {release: 'Gaia DR4', credit: 'ESA/Gaia/DPAC', licence: 'CC BY-NC 3.0 IGO'}
);
