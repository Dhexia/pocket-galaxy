SELECT
    source_id::VARCHAR AS source_id,
    ra,
    dec,
    distance,
    parallax,
    parallax_over_error,
    pmra,
    pmdec,
    phot_g_mean_mag,
    bp_rp,
    ruwe,
    ag,
    ebpminrp
FROM sources
WHERE {condition}
ORDER BY phot_g_mean_mag, sources.source_id
LIMIT $limit;
