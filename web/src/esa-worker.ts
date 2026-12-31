// Reads every source of a disc in the files of ESA, away from the thread that draws. It serves one read.
import { cachedAsyncBuffer, parquetMetadataAsync, parquetScan } from "hyparquet";
import { decompressZstd } from "hyparquet-compressors";
import { COLUMNS, END_OF_FILE, firstSource, type FilePart } from "./esa-files.ts";
import { direction, inDisc, type Disc } from "./healpix.ts";
import { distanceOf, packSources, type Source, type Sources } from "./sources.ts";

export interface EsaRequest {
  readonly disc: Disc;
  readonly files: readonly FilePart[];
  readonly layerBounds: readonly number[];
}
/** The bytes received so far, as often as they change, then the sources. */
export type EsaAnswer = { readonly bytes: number } | { readonly sources: Sources } | { readonly error: string };

const answer = (message: EsaAnswer, transfer: Transferable[] = []): void => self.postMessage(message, { transfer });

// The server of ESA is public: a read takes no more of it than a page does.
const MOST_REQUESTS = 6;
let requests = 0;
const waiting: (() => void)[] = [];

/** Runs a request once there is room for it. */
async function inTurn<T>(request: () => Promise<T>): Promise<T> {
  if (requests === MOST_REQUESTS) await new Promise<void>((resolve) => waiting.push(resolve));
  else requests++;
  try {
    return await request();
  } finally {
    // The next one takes the room as it is.
    const next = waiting.shift();
    if (next) next();
    else requests--;
  }
}

let received = 0;

async function download(url: string, from: number, to: number): Promise<ArrayBuffer> {
  // Any other header, or a range without both ends, and the browser would first ask a question that ESA refuses.
  const part = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` } });
  if (part.status !== 206) throw new Error(`${url}: HTTP ${part.status}`);
  const bytes = await part.arrayBuffer();
  received += bytes.byteLength;
  answer({ bytes: received });
  return bytes;
}

/** The sources of a disc in one file. Its page indexes say which rows to read. */
async function sourcesOf({ url, bytes, pixels }: FilePart, disc: Disc): Promise<Source[]> {
  const file = cachedAsyncBuffer({ byteLength: bytes, slice: (from, to = bytes) => inTurn(() => download(url, from, to)) });
  const { ranges, readColumn } = await parquetScan({
    file,
    metadata: await parquetMetadataAsync(file, { initialFetchSize: END_OF_FILE }),
    columns: [...COLUMNS],
    compressors: { ZSTD: (input) => decompressZstd(input) },
    usePageIndex: true,
    pruningFilter: { $or: pixels.map(([first, last]) => ({ source_id: { $gte: firstSource(first), $lt: firstSource(last + 1) } })) },
  });
  const parts = await Promise.all(ranges.map(async (rows) => {
    const read = <T>(column: (typeof COLUMNS)[number]): Promise<ArrayLike<T>> => readColumn({ column, ...rows }) as Promise<never>;
    const [ra, dec, magnitude, color, parallax, overError, bias, unreliable] = await Promise.all([
      read<number>("ra"), read<number>("dec"), read<number>("phot_g_mean_mag"), read<number | null>("bp_rp"),
      read<number | null>("parallax"), read<number | null>("parallax_over_error"),
      read<number | null>("tentative_parallax_bias"), read<boolean | null>("unreliable_astrometry"),
    ]);
    const sources: Source[] = [];
    for (let row = 0; row < ra.length; row++) {
      const at = direction(ra[row], dec[row]);
      if (!inDisc(disc, at)) continue;
      const distance = distanceOf({ parallax: parallax[row], overError: overError[row], bias: bias[row], unreliable: unreliable[row] });
      sources.push({ at, magnitude: magnitude[row], color: color[row], distance });
    }
    return sources;
  }));
  return parts.flat();
}

self.addEventListener("message", async ({ data: { disc, files, layerBounds } }: MessageEvent<EsaRequest>) => {
  try {
    const parts = await Promise.all(files.map((file) => sourcesOf(file, disc)));
    const sources = packSources("esa", parts.flat(), layerBounds);
    answer({ sources }, [sources.directions.buffer, sources.looks.buffer]);
  } catch (error) {
    answer({ error: String(error) });
  }
});
