import sys
from pathlib import Path

import uvicorn

from pocket_galaxy.api import Catalogue, create_app

folder, host = sys.argv[1:]
# One process: another one would open its own DuckDB, with as much memory again.
uvicorn.run(create_app(Catalogue(Path(folder))), host=host, port=8000)
