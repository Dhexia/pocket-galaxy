-- The ranges of pixels only spare reading: the distance to the centre decides.
SELECT count(*), min(phot_g_mean_mag)
FROM sources
WHERE
    ({ranges})
    AND sin(radians(dec)) * {sine}::DOUBLE
    + cos(radians(dec)) * {cosine}::DOUBLE * cos(radians(ra - {ra}::DOUBLE)) >= {nearest}::DOUBLE;
