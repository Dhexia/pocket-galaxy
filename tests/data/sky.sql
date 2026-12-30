-- A few sources in each of the twelve base pixels of HEALPix, with the closest to each pole.
COPY (
    SELECT _healpix_29, ra, dec
    FROM read_parquet([
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=3/Dir=0/Npix=63.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=2/Dir=0/Npix=31.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=2/Dir=0/Npix=47.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=3/Dir=0/Npix=255.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=2/Dir=0/Npix=64.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=3/Dir=0/Npix=320.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=3/Dir=0/Npix=384.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=6/Dir=20000/Npix=28672.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=3/Dir=0/Npix=512.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=3/Dir=0/Npix=576.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=3/Dir=0/Npix=640.parquet',
        'https://data.lsdb.io/hats/gaia_dr4/gaia/dataset/Norder=3/Dir=0/Npix=704.parquet'
    ])
    QUALIFY
        row_number() OVER (PARTITION BY _healpix_29 >> 58 ORDER BY _healpix_29 % 99991) <= 8
        OR row_number() OVER (PARTITION BY _healpix_29 >> 58 ORDER BY abs(dec) DESC) = 1
    ORDER BY _healpix_29
) TO 'tests/data/sky.parquet' (
    FORMAT parquet,
    COMPRESSION zstd,
    KV_METADATA {release: 'Gaia DR4', credit: 'ESA/Gaia/DPAC', licence: 'CC BY-NC 3.0 IGO'}
);
