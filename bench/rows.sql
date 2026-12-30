-- The columns of the measurements, in the order of the sky.
SELECT
    source_id,
    ra,
    dec,
    -- The order of the rows. It differs from the healpix29 of ESA for 3 rows in 14 million.
    _healpix_29 AS healpix29,
    (parallax - tentative_parallax_bias)::FLOAT AS parallax,
    parallax_over_error,
    pmra::FLOAT AS pmra,
    pmdec::FLOAT AS pmdec,
    phot_g_mean_mag,
    bp_rp,
    ruwe,
    ag,
    ebpminrp,
    is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias) AS known
FROM read_parquet($source)
WHERE hash(source_id) % 100 < $percent;
