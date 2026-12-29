-- Among the sources with a known distance: the share without a bias, then the median change of distance.
SELECT
    avg((tentative_parallax_bias IS NULL)::INTEGER),
    median(abs(parallax / (parallax - tentative_parallax_bias) - 1))
FROM sources
WHERE known;
