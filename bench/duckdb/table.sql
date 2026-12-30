CREATE OR REPLACE TABLE sources (
    source_id BIGINT NOT NULL,
    ra DOUBLE NOT NULL,
    dec DOUBLE NOT NULL,
    healpix29 BIGINT NOT NULL,
    parallax FLOAT,
    parallax_over_error FLOAT,
    pmra FLOAT,
    pmdec FLOAT,
    phot_g_mean_mag FLOAT NOT NULL,
    bp_rp FLOAT,
    ruwe FLOAT,
    ag FLOAT,
    ebpminrp FLOAT,
    known BOOLEAN NOT NULL
);
