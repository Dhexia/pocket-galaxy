SELECT
    _healpix_29 >> (2 * (29 - $level)) AS pixel,
    magnitude_slice(phot_g_mean_mag)::UTINYINT AS slice,
    count(*)::UINTEGER AS total,
    count_if(
        is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias)
    )::UINTEGER AS known
FROM read_parquet($file)
GROUP BY pixel, slice
ORDER BY pixel, slice;
