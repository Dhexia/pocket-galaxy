# Pocket Galaxy

An out-of-core batch pipeline that pre-aggregates [Gaia DR4](https://www.cosmos.esa.int/web/gaia/dr4), two billion rows
and 581 GB of Parquet, into 172 MB of static tiles. The map is served without a database or an API. The project shows
which queries a pre-aggregate can serve, and will measure what the others cost in three engines.

<p align="center">
  <a href="https://dhexia.github.io/pocket-galaxy/"><img src="docs/open-map.svg" alt="Open the map"></a>
</p>

![The bytes left at each step: 581 GB in the source, 60 GB in 7 columns, 665 MB of partial aggregates, 172 MB of tiles, 1.5 MB for the first view](docs/pipeline.svg)

| Journey | Known distances |
|---|---|
| ![The two billion sources on a black sky: the Milky Way with its dust, and the Magellanic Clouds](docs/journey.jpg) | ![The same sky, where each pixel has the colour of its limit magnitude, from yellow in the Galactic bulge to violet](docs/science.jpg) |
| Move away from the Sun: the sources appear layer by layer. Here, all of them. | How faint a source can be before its distance is lost. |

## The question, and the fun part

**Can two billion rows be explored without a database?**

For the map, yes: its counts are computed once, into 172 MB of static files. For a free filter, no: it needs an engine,
and the benchmark will measure its time and memory in DuckDB, PostgreSQL and ClickHouse.

For fun, the map also draws the 111 million sources brighter than G = 16.5 one by one, and places in 3D the 15 million
brighter than G = 14 with a known distance. They take 589 MB, within the 1 GB of GitHub Pages. With a server, this would
be a query, not a copy.

The fainter ones stay at ESA. From close by, a click reads every source in view from the files of the catalogue: the
browser finds the rows in the page index of Parquet, and requests only their bytes. The Pleiades take 3 MB of the 581 GB.

## Pipeline design

| Concept | In this pipeline | Proof |
|---|---|---|
| **Column pruning** | 7 columns of 123, by range requests on remote Parquet: a tenth of the bytes. | [`column_sizes.csv`](docs/column_sizes.csv) |
| **Partitioning and sort order** | The source is partitioned by range and sorted on the [HEALPix](https://healpix.sourceforge.io) key. Each partition is aggregated alone, without a shuffle or an external sort. | [`test_fetch.py`](tests/python/test_fetch.py) |
| **Grain** | One row per pixel, one counter per distance layer or magnitude slice. The grid bounds the size, not the number of sources. | [`design.pdf`](docs/design.pdf) |
| **Mergeable aggregates** | Partial states are counts and integer sums, and a mean keeps both. Every zoom level is a merge, not a new scan. | [`test_tiles.py`](tests/python/test_tiles.py) |
| **Bounded memory** | Two billion rows go through a container limited to 1 GB, without swap. Peak resident memory: 659 MB. | `make build-1gb` |
| **Idempotent restarts** | One checkpoint per partition, published by an atomic rename. An interrupted build resumes and writes the same bytes. | [`test_tiles.py`](tests/python/test_tiles.py) |
| **Data quality** | Row count against the Parquet footer, sort order, key range, NaN. The first violation fails the build. | [`test_fetch.py`](tests/python/test_fetch.py) |
| **Reconciliation** | Every zoom level adds up to the same total, and 786,432 pixels match the counts that [LSDB](https://lsdb.io) publishes. | `make verify` |

Python runs the steps, DuckDB executes them, and the transformations are SQL files. The page is TypeScript and WebGL 2,
without a framework, and reads the Parquet tiles itself. The [design document](docs/design.pdf) gives the decisions and
the alternatives that were rejected.

## Run it

You need [uv](https://docs.astral.sh/uv/), Node 26 and make.

```sh
make fetch build serve
```

This maps one region around the Pleiades, from a download of 49 MB. For the full sky, `make site` downloads the
ready-made files (774 MB) and writes the page in `web/dist`. `make check` runs the linters, the types and the tests.

## Next: the queries that a pre-aggregate cannot serve

An ad hoc filter needs an engine. The benchmark compares two column stores, DuckDB and ClickHouse, with a row store,
PostgreSQL, on the same rows in the same sort order. It varies the columns scanned, the clustering of the rows, and the
memory against the working set: 2, 8 and 32 GB, with a cold and a warm cache. It also runs up to 16 clients at once. The
predictions were written before any engine was measured, and each can be false.

`make api` answers such queries on one region: a FastAPI service over DuckDB, in a container without root rights. Its
memory is capped, and it refuses a fifth request at once. The map never calls it.

<details>
<summary><b>More detail: what the data show, and the limits</b></summary>
<br>

- **A precise parallax can be wrong.** In a crowded field of the Galactic bulge, the usual cut on the error puts 8,225
  sources within 100 parsecs of the Sun. About 6 are expected, and the three conditions used here leave 3 (`make survey`).
- **Most distances are lost beyond G = 16.31.** Over the full sky, 6.3% of the sources have a known one.
- **The distances agree with published ones.** The map holds 297,881 sources within 100 parsecs, for
  [about 301,000 expected](https://arxiv.org/abs/2012.02061). The Pleiades are at 135.4 ± 0.2 parsecs, and at
  [136.2 ± 1.2 by radio](https://arxiv.org/abs/1408.6544).

<p align="center">
  <img src="docs/hr.png" width="450" alt="Luminosity of 57,984 sources against their temperature: the main sequence, with the Sun on it, the giants above and a few white dwarfs below"><br>
  <sub>Hertzsprung-Russell diagram of one file of the catalogue, with the same rule as the map (<code>make hr</code>)</sub>
</p>

<p align="center">
  <img src="docs/hr-comparison.png" width="800" alt="Three diagrams of the same file, by colour and absolute magnitude: 58,258 sources as observed, 57,971 corrected for dust, where the Sun falls on the main sequence, and 54,815 with ruwe below 1.4"><br>
  <sub>The same file by colour and absolute magnitude: as observed, corrected for dust, and with the usual cut on <code>ruwe</code></sub>
</p>

- A known distance means known to about 10% or better. Near and bright sources pass this test more often, so Journey does
  not show the density of the Galaxy.
- In the four regions measured, 84 to 91% of these sources are in their true layer (`make layers`). In the crowded field,
  about 1.6% of the known distances are false (`make survey`).
- The limit magnitude is where distances are lost, not the depth of the survey.
- The page lists the other limits, under "About this map".

</details>

## Licence

The code is under the [MIT licence](LICENSE). The data, and everything derived from them, tiles and pictures included,
are under CC BY-NC 3.0 IGO: ESA/Gaia/DPAC. See [LICENSE-DATA](LICENSE-DATA) for the full credit.
