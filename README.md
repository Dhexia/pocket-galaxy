# Pocket Galaxy

A data pipeline that reduces [Gaia DR4](https://www.cosmos.esa.int/web/gaia/dr4), two billion rows and 581 GB of Parquet,
to a map made of small static files. No database and no API stand behind it. The project shows when a database can be
avoided, and will measure what it costs when it cannot.

**[Open the map](https://dhexia.github.io/pocket-galaxy/)**

```mermaid
flowchart LR
    catalogue["Gaia DR4<br/>2,000,033,276 rows<br/>123 columns, 581 GB"]
    partition["One partition<br/>7 columns<br/>checked, then deleted"]
    counts["Counts<br/>per pixel, distance<br/>and magnitude"]
    tiles["3,480 tiles<br/>Parquet<br/>188 MB"]
    page["Browser<br/>WebGL 2"]
    catalogue -->|DuckDB over HTTP| partition -->|SQL| counts -->|SQL| tiles -->|static files| page
```

**Status.** The map of the full sky is online. The measurements of the databases come next.

| Journey | Science |
|---|---|
| ![The two billion sources on a black sky: the Milky Way with its dust, and the Magellanic Clouds](docs/journey.jpg) | ![The same sky, where each pixel has the colour of its limit magnitude, from yellow in the Galactic bulge to violet](docs/science.jpg) |
| Move away from the Sun: the sources appear layer by layer. Here, all of them. | How faint a source can be before its distance is lost. |

## The pipeline

| Property | How | Proof |
|---|---|---|
| **Reads little** | Parquet is read by column over HTTP: 7 columns of 123, a tenth of the bytes in the ESA files. | [`column_sizes.csv`](docs/column_sizes.csv) |
| **Never sorts two billion rows** | The source is the [LSDB](https://lsdb.io) copy, already in the order of the sky. The order is checked, not assumed. | [`test_fetch.py`](tests/python/test_fetch.py) |
| **Never stores the catalogue** | Partitions are read one at a time: copied, checked, counted, deleted. | [`test_tiles.py`](tests/python/test_tiles.py) |
| **Refuses bad input** | The rows, their order and their place in the sky are checked. The first difference stops the build. | [`test_fetch.py`](tests/python/test_fetch.py) |
| **Restarts safely** | A file gets its final name once it is complete. An interrupted build resumes and gives the same bytes. | [`test_tiles.py`](tests/python/test_tiles.py) |
| **Loses no row** | Every zoom level must hold the same number of sources, or the build fails. | [`test_tiles.py`](tests/python/test_tiles.py) |
| **Agrees with a published count** | Each of the 786,432 pixels of level 8 has the number of sources that LSDB publishes for its copy. | `make verify` |

The full sky was built in a container limited to 1 GB of memory, without swap. The process used 484 MB at its peak, the
file cache of the system not included (`make build-1gb`). The [design document](docs/design.pdf) gives the requirements,
the decisions and the alternatives that were rejected.

## Run it

You need [uv](https://docs.astral.sh/uv/) (tested with 0.12), Node 26 and make.

```sh
make fetch build serve
```

This downloads one region of 1,555,638 sources around the Pleiades (49 MB), builds its tiles (0.9 MB) and prints the
address of the map. For the full sky, `make build SOURCE=https://data.lsdb.io/hats/gaia_dr4/gaia/` reads about a tenth of
the catalogue over the network. To skip it, `make site` downloads the tiles of the full sky (188 MB) and builds the page
that is online, in `web/dist`.

`make check` runs the linters, the types and the tests, like the CI. Its first run downloads Chromium. On Linux,
`npx playwright install-deps chromium` adds the system libraries that Chromium may lack. Once the tools are installed, the
tests need no network.

## Next: when a database is needed

Tiles answer the questions planned in advance. A free filter needs an engine. DuckDB, ClickHouse and PostgreSQL will hold
the same rows in the same order, up to two billion, with 2, 8 and 32 GB of memory. The protocol and its predictions were
written before any measurement, and each prediction can be false. One of them: with shuffled rows, a search by position
takes at least 10 times longer in both column engines.

## What the data show so far

| Finding | Command |
|---|---|
| **A precise parallax can be wrong.** In a crowded field of the Galactic bulge, the usual cut on the error alone puts 8,225 sources within 100 parsecs of the Sun. About 6 are expected. The usual cut on the quality of the fit, `ruwe` below 1.4, still leaves 651. The three conditions used here leave 3. | `make survey` |
| **Distances are lost quickly.** Over the full sky, most of them are unknown beyond G = 16.31, and 6.3% of the sources have one. Around the Pleiades, 18% do. In that crowded field, 0.5% do: 57% of its sources come from a special observing mode, which sees fainter ones and gives none of them a known distance. | `make build serve` on the full sky, `make survey` |
| **The neighbourhood of the Sun has the expected size.** The map holds 297,881 sources within 100 parsecs. About 301,000 are expected, from the [Gaia Catalogue of Nearby Stars](https://arxiv.org/abs/2012.02061). False and missing distances can cancel out in such a total. | `make build serve` on the full sky |
| **The distances agree with a known cluster.** The members of the Pleiades, chosen by their motion and not by their parallax, are at 135.4 ± 0.2 parsecs. [By radio](https://arxiv.org/abs/1408.6544), they are at 136.2 ± 1.2. | `make check` |

A known distance also tells how much light a source really gives off. This is the Hertzsprung-Russell diagram of one file
of the catalogue, just south of the Pleiades. It is made with the same rule as the map (`make hr`).

<img src="docs/hr.png" width="450" alt="Luminosity of 57,984 sources against their temperature: the main sequence, with the Sun on it, the giants above and a few white dwarfs below">

## Limits

- A known distance means known to about 10% or better. Near and bright sources pass this test more often, so Journey does
  not show the density of the Galaxy.
- With the published errors, 87 to 91% of these sources are in their true layer, in the four regions measured. These errors
  can be [1.3 times too small](https://arxiv.org/abs/2612.03167): the share is then 84 to 88% (`make layers`).
- In the crowded field above, about 1.6% of the known distances are false. This is an estimate: it counts the negative
  parallaxes that are as precise. In the three other regions, it gives 0.01% or less (`make survey`).
- At 200 parsecs, Journey shows stripes below the Galactic centre. Many of these sources hardly move across the sky, like
  the distant ones of the bulge: their distances are most likely false.
- The limit magnitude is where distances are lost, not the depth of the survey. Small differences between neighbouring
  pixels are mostly chance.
- Nine crowded fields were [observed in a special mode](https://arxiv.org/abs/2612.06191), among them Omega Centauri and
  the densest parts of the Magellanic Clouds. They show sources about 3 magnitudes fainter, so more of them.
- About three million binaries have [no parallax](https://www.cosmos.esa.int/web/gaia/dr4-known-issues) in the main table.
  They count as sources without a known distance.
- The brightness of Journey adapts to the view, and its colours are exaggerated.
- The page needs WebGL 2. It is tested in Chromium only.

## Licence

The code is under the [MIT licence](LICENSE). The data, and everything derived from them, tiles and pictures included,
are under CC BY-NC 3.0 IGO: ESA/Gaia/DPAC. See [LICENSE-DATA](LICENSE-DATA) for the full credit.
