CREATE INDEX sources_brin ON sources USING brin (healpix29, source_id);

-- What Q3, Q4 and Q5 group by. Without them, the planner expects millions of groups for Q5, and
-- reads the table with one process instead of eight. The expressions are those of the queries.
CREATE STATISTICS sources_slices (ndistinct) ON
    (healpix29 >> 46),
    (CASE
        WHEN phot_g_mean_mag < 11 THEN 0
        WHEN phot_g_mean_mag < 13 THEN 1
        ELSE least(17, 2 + floor((phot_g_mean_mag::float8 - 13) * 2))::integer
    END)
FROM sources;
CREATE STATISTICS sources_bins (ndistinct) ON
    (floor(bp_rp::float8 / 0.02)::integer),
    (floor(
        (phot_g_mean_mag::float8 + 5 - 5 * log10(1000 / greatest(0.001, parallax::float8))) / 0.05
    )::integer)
FROM sources;

ANALYZE sources;
