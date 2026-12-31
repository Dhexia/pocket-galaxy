import type { EsaAnswer, EsaRequest } from "./esa-worker.ts";
import type { Sources } from "./sources.ts";

/** Reads the sources of a disc in the files of ESA. `onProgress` gets the bytes received so far. */
export async function readEsa(request: EsaRequest, stop: AbortSignal, onProgress: (bytes: number) => void): Promise<Sources> {
  const worker = new Worker(new URL("./esa-worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<Sources>((resolve, reject) => {
      stop.addEventListener("abort", () => reject(stop.reason));
      worker.addEventListener("error", ({ message }) => reject(new Error(message)));
      worker.addEventListener("message", ({ data }: MessageEvent<EsaAnswer>) => {
        if ("bytes" in data) onProgress(data.bytes);
        else if ("sources" in data) resolve(data.sources);
        else reject(new Error(data.error));
      });
      worker.postMessage(request);
    });
  } finally {
    // It also ends the downloads of a read that failed, or that nobody waits for any more.
    worker.terminate();
  }
}
