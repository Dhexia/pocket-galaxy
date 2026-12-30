-- One row of KnownDistances. Near means closer than 100 pc.
SELECT
    avg(special_mode::INTEGER),
    avg(known::INTEGER),
    avg((NOT known)::INTEGER) FILTER (precise),
    count(*) FILTER (precise AND near),
    count(*) FILTER (precise AND near AND ruwe < 1.4),
    count(*) FILTER (known AND near),
    count(*) FILTER (negative) / count(*) FILTER (known),
    median(abs(parallax / (parallax - tentative_parallax_bias) - 1)) FILTER (known)
FROM (SELECT *, parallax - coalesce(tentative_parallax_bias, 0) > 10 AS near FROM sources);
