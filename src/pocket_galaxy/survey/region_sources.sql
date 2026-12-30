-- Layer 15 holds every source without a known distance.
CREATE OR REPLACE TEMP TABLE sources AS
WITH checked AS (
    SELECT
        *,
        coalesce(parallax_over_error > 10, false) AS precise,
        is_known(parallax_over_error, unreliable_astrometry, tentative_parallax_bias) AS known
    FROM read_parquet($files)
    WHERE healpix29 >> (2 * (29 - $level)) = $pixel
)

SELECT
    healpix29,
    parallax,
    tentative_parallax_bias,
    bp_rp,
    ruwe,
    precise,
    known,
    -- With the sign of the parallax reversed, only a wrong parallax passes the rule.
    is_known(-parallax_over_error, unreliable_astrometry, tentative_parallax_bias) AS negative,
    astrometry_origin = 'crowded_field_source' AS special_mode,
    CASE
        WHEN known THEN distance_layer(distance(parallax, tentative_parallax_bias)) ELSE 15
    END::UTINYINT AS layer,
    magnitude_slice(phot_g_mean_mag)::UTINYINT AS slice
FROM checked;
