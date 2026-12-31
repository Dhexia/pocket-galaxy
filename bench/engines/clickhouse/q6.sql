SELECT count(*), max(bp_rp)
FROM sources
WHERE phot_g_mean_mag <= toFloat32({parameter});
