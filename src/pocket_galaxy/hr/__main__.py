import sys
from pathlib import Path

from pocket_galaxy.hr import (
    count_observed,
    count_physical,
    draw_comparison,
    draw_observed,
    draw_physical,
)

*files, output = sys.argv[1:]
folder = Path(output)
folder.mkdir(parents=True, exist_ok=True)
observed = count_observed(files)
draw_observed(observed, folder / "observed.png")
draw_physical(count_physical(files), folder / "physical.png")
# ruwe is missing for most of the binaries that Gaia solved, so the usual cut drops them.
panels = {
    "As observed": observed,
    "Corrected for dust": count_observed(files, dust_corrected=True),
    "Only ruwe below 1.4": count_observed(files, max_ruwe=1.4),
}
draw_comparison(panels, folder / "comparison.png")
