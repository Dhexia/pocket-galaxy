import type { Work } from "./worker.ts";

type Name = keyof Work;
type Result<N extends Name> = Awaited<ReturnType<Work[N]>>;
type Details<N extends Name> = Parameters<Work[N]> extends [string, ...infer Rest] ? Rest : never;

export interface Request {
  readonly id: number;
  readonly name: Name;
  readonly parameters: readonly unknown[];
}
export type Answer = { readonly id: number } & ({ readonly result: Result<Name> } | { readonly error: string });

/** Asks the worker for a file of the site. The answer is null when the site does not have it. */
export class Reader {
  readonly #worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  readonly #waiting = new Map<number, (answer: Answer) => void>();
  #last = 0;

  constructor() {
    this.#worker.addEventListener("message", ({ data }: MessageEvent<Answer>) => {
      this.#waiting.get(data.id)?.(data);
      this.#waiting.delete(data.id);
    });
  }

  read<N extends Name>(name: N, path: string, ...details: Details<N>): Promise<Result<N>> {
    const url = new URL(import.meta.env.BASE_URL + path, document.baseURI).href;
    const id = ++this.#last;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, (answer) => {
        if ("error" in answer) reject(new Error(answer.error));
        else resolve(answer.result as Result<N>);
      });
      this.#worker.postMessage({ id, name, parameters: [url, ...details] } satisfies Request);
    });
  }
}
