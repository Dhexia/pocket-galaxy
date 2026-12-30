CREATE OR REPLACE TABLE sources (
    source_id Int64,
    ra Float64,
    dec Float64,
    healpix29 Int64,
    parallax Nullable(Float32),
    parallax_over_error Nullable(Float32),
    pmra Nullable(Float32),
    pmdec Nullable(Float32),
    phot_g_mean_mag Float32,
    bp_rp Nullable(Float32),
    ruwe Nullable(Float32),
    ag Nullable(Float32),
    ebpminrp Nullable(Float32),
    known Bool,
    INDEX source_ids source_id TYPE minmax
)
ENGINE = MergeTree
ORDER BY healpix29;
