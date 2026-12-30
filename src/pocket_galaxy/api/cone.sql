-- The ranges of pixels only spare reading: the distance to the centre decides.
({ranges})
AND sin(radians(dec)) * sin(radians($dec))
+ cos(radians(dec)) * cos(radians($dec)) * cos(radians(ra - $ra)) >= cos(radians($radius))
