-- Fifteen distance layers bounded at 100 * 2^(k/2) parsecs, then layer 15 for every other source.
-- 1000 / parallax is the distance in parsecs, hence the 10 / parallax.
-- The bias is subtracted from the parallax. Where Gaia gives none, the published parallax is kept.
CREATE OR REPLACE TEMP TABLE sources AS
SELECT
    healpix29,
    parallax,
    tentative_parallax_bias,
    bp_rp,
    coalesce(parallax_over_error > 10, false) AS known,
    CASE
        -- The floor of 0.001 mas is 1 Mpc: it sends a corrected parallax below zero to the last layer.
        WHEN parallax_over_error > 10 THEN greatest(0, least(14, ceil(2 * log2(
            10 / greatest(0.001, parallax - coalesce(tentative_parallax_bias, 0))
        ))))
        ELSE 15
    END::UTINYINT AS layer,
    CASE
        WHEN phot_g_mean_mag < 11 THEN 0
        WHEN phot_g_mean_mag < 13 THEN 1
        ELSE least(17, 2 + floor((phot_g_mean_mag - 13) / 0.5))
    END::UTINYINT AS slice
FROM read_parquet($files)
WHERE healpix29 >> (2 * (29 - $level)) = $pixel;
