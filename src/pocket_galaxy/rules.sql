-- Layer k ends at 100 * 2^(k/2) parsecs. Layer 14 holds the known distances beyond.
CREATE TEMP MACRO layer_bounds() AS [100 * 2 ** (k / 2) for k in range(14)];

-- G magnitude: below 11, from 11 to 13, then steps of 0.5. The last slice has no end.
CREATE TEMP MACRO slice_bounds() AS [11.0] || [13 + k / 2 for k in range(16)];

-- A precise parallax can still be wrong: crowded fields put sources of the bulge next to the Sun.
CREATE TEMP MACRO is_known(parallax_over_error, unreliable_astrometry, bias) AS coalesce(
    parallax_over_error > 10 AND unreliable_astrometry IS DISTINCT FROM true AND bias IS NOT NULL,
    false
);

-- In parsecs. The floor of 0.001 mas avoids a division by zero, or by a parallax that is only noise.
CREATE TEMP MACRO distance(parallax, bias) AS 1000 / greatest(0.001, parallax - bias);

-- A twelfth of a layer, so 3% wide. Step s ends at 100 * 2^(s/24) parsecs. The small number keeps a
-- distance on the edge of a layer in that layer: log2 can miss it by its last digit.
CREATE TEMP MACRO distance_step(distance) AS ceil(24 * log2(distance / 100) - 0.000001);

-- What the magnitude would be at 10 parsecs, if no dust dimmed the source.
CREATE TEMP MACRO absolute_magnitude(magnitude, distance) AS magnitude + 5 - 5 * log10(distance);

CREATE TEMP MACRO distance_layer(distance) AS
len(list_filter(layer_bounds(), lambda bound: bound < distance));

CREATE TEMP MACRO magnitude_slice(magnitude) AS
len(list_filter(slice_bounds(), lambda bound: bound <= magnitude));
