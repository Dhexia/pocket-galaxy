DROP TABLE IF EXISTS sources;
CREATE TABLE sources (
    source_id bigint NOT NULL,
    ra double precision NOT NULL,
    dec double precision NOT NULL,
    healpix29 bigint NOT NULL,
    parallax real,
    parallax_over_error real,
    pmra real,
    pmdec real,
    phot_g_mean_mag real NOT NULL,
    bp_rp real,
    ruwe real,
    ag real,
    ebpminrp real,
    known boolean NOT NULL
) WITH (parallel_workers = 7);
