-- The ranges of pixels only spare reading: the distance to the centre decides.
SELECT count(*), min(phot_g_mean_mag)
FROM sources
WHERE
    ({ranges})
    AND sin(radians(dec)) * {sine}
    + cos(radians(dec)) * {cosine} * cos(radians(ra - {ra})) >= {nearest};
