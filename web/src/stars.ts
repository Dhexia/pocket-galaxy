import colorCode from "./color.glsl?raw";
import { Program } from "./gl.ts";
import type { Sources } from "./sources.ts";
import fragmentCode from "./stars.frag.glsl?raw";
import vertexCode from "./stars.vert.glsl?raw";
import type { View } from "./view.ts";

interface StarSet {
  readonly layout: WebGLVertexArrayObject;
  readonly buffers: readonly WebGLBuffer[];
  count: number;
}

/** Sources drawn as points of light, in numbered sets. */
export class StarField {
  readonly #gl: WebGL2RenderingContext;
  readonly #program: Program;
  readonly #sets = new Map<number, StarSet>();

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#program = new Program(gl, colorCode + vertexCode, fragmentCode);
  }

  /** Puts sources in a set, in place of those it held. */
  fill(number: number, { directions, looks }: Sources): void {
    const gl = this.#gl;
    const set = this.#sets.get(number) ?? this.#newSet();
    [directions, looks].forEach((data, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, set.buffers[i]);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    });
    set.count = looks.length / 3;
    this.#sets.set(number, set);
  }

  /**
   * Draws some sets with their opacity. `near` goes from 0, for a wide view, to 1, for a close one,
   * and `eye` from 0 to 1, to keep only what the eye sees.
   */
  draw(view: View, limit: number, near: number, eye: number, sets: readonly (readonly [number: number, opacity: number])[]): void {
    const gl = this.#gl;
    this.#program.use(view);
    gl.uniform1f(this.#program.at("limit"), limit);
    gl.uniform1f(this.#program.at("near"), near);
    gl.uniform1f(this.#program.at("eye"), eye);
    gl.uniform1f(this.#program.at("ratio"), gl.drawingBufferWidth / view.width);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (const [number, opacity] of sets) {
      const set = this.#sets.get(number);
      if (!set) continue;
      gl.uniform1f(this.#program.at("opacity"), opacity);
      gl.bindVertexArray(set.layout);
      gl.drawArrays(gl.POINTS, 0, set.count);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  #newSet(): StarSet {
    const gl = this.#gl;
    const layout = gl.createVertexArray();
    gl.bindVertexArray(layout);
    const buffers = ["direction", "look"].map((name) => {
      const [place, buffer] = [this.#program.input(name), gl.createBuffer()];
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);
      return buffer;
    });
    gl.bindVertexArray(null);
    return { layout, buffers, count: 0 };
  }
}
