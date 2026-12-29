-- Among the sources above the cut: the share dropped by the two other conditions, the sources closer
-- than 100 pc with the cut alone, then with all conditions, and the median effect of the bias.
SELECT
    avg((NOT known)::INTEGER),
    count(*) FILTER (parallax - coalesce(tentative_parallax_bias, 0) > 10),
    count(*) FILTER (known AND parallax - tentative_parallax_bias > 10),
    median(abs(parallax / (parallax - tentative_parallax_bias) - 1)) FILTER (known)
FROM sources
WHERE precise;
