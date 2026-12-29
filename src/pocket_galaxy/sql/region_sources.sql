-- Fifteen distance layers bounded at 100 * 2^(k/2) parsecs, then layer 15 for every other source.
-- 1000 / parallax is the distance in parsecs, hence the 10 / parallax.
-- A precise parallax can still be wrong: crowded fields put sources of the bulge next to the Sun.
CREATE OR REPLACE TEMP TABLE sources AS
WITH checked AS (
    SELECT
        *,
        coalesce(parallax_over_error > 10, false) AS precise,
        coalesce(
            parallax_over_error > 10
            AND unreliable_astrometry IS DISTINCT FROM true
            AND tentative_parallax_bias IS NOT NULL,
            false
        ) AS known
    FROM read_parquet($files)
    WHERE healpix29 >> (2 * (29 - $level)) = $pixel
)

SELECT
    healpix29,
    parallax,
    tentative_parallax_bias,
    bp_rp,
    precise,
    known,
    CASE
        -- The floor of 0.001 mas is 1 Mpc: it sends a corrected parallax below zero to the last layer.
        WHEN known THEN greatest(0, least(14, ceil(2 * log2(
            10 / greatest(0.001, parallax - tentative_parallax_bias)
        ))))
        ELSE 15
    END::UTINYINT AS layer,
    CASE
        WHEN phot_g_mean_mag < 11 THEN 0
        WHEN phot_g_mean_mag < 13 THEN 1
        ELSE least(17, 2 + floor((phot_g_mean_mag - 13) / 0.5))
    END::UTINYINT AS slice
FROM checked;
