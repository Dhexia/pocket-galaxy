from math import exp, expm1

# Fits of the CIE 1931 curves x, y and z: amplitude, mean in nm, inverse width below and above it.
# Wyman, Sloan and Shirley (2013), table 1: jcgt.org/published/0002/02/01
CURVES = (
    (
        (0.362, 442.0, 0.0624, 0.0374),
        (1.056, 599.8, 0.0264, 0.0323),
        (-0.065, 501.1, 0.0490, 0.0382),
    ),
    ((0.821, 568.8, 0.0213, 0.0247), (0.286, 530.9, 0.0613, 0.0322)),
    ((1.217, 437.0, 0.0845, 0.0278), (0.681, 459.0, 0.0385, 0.0725)),
)
XYZ_TO_RGB = ((3.2406, -1.5372, -0.4986), (-0.9689, 1.8758, 0.0415), (0.0557, -0.2040, 1.0570))
# Second radiation constant, in nm K.
C2 = 1.4388e7
# Real star colours are pale. Above 1, this exponent deepens them so that the classes stand apart.
DEPTH = 1.7


def eye_response(lobes: tuple[tuple[float, float, float, float], ...], wavelength: int) -> float:
    return sum(
        amplitude * exp(-(((wavelength - mean) * (below if wavelength < mean else above)) ** 2) / 2)
        for amplitude, mean, below, above in lobes
    )


def star_color(kelvin: float) -> tuple[float, float, float]:
    """Exaggerated sRGB colour of a black body, as bright as the screen allows."""
    light = {wave: wave**-5 / expm1(C2 / (wave * kelvin)) for wave in range(380, 781, 5)}
    xyz = [sum(eye_response(lobes, wave) * light[wave] for wave in light) for lobes in CURVES]
    linear = [
        max(0.0, sum(weight * value for weight, value in zip(row, xyz, strict=True)))
        for row in XYZ_TO_RGB
    ]
    red, green, blue = ((channel / max(linear)) ** DEPTH for channel in linear)
    return encode(red), encode(green), encode(blue)


def encode(linear: float) -> float:
    return 12.92 * linear if linear <= 0.0031308 else 1.055 * linear ** (1 / 2.4) - 0.055
