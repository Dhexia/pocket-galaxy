-- The magnitudes that keep each share of the rows, in percent.
SELECT quantile_disc(phot_g_mean_mag, [share / 100 FOR share IN $shares])
FROM read_parquet($files);
