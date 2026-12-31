import colorCode from "./color.glsl?raw";
import { Program } from "./gl.ts";
import type { Sources } from "./sources.ts";
import starCode from "./star.glsl?raw";
import fragmentCode from "./stars.frag.glsl?raw";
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

  /** The shader gives each source its place, its size and its colour. */
  constructor(gl: WebGL2RenderingContext, shader: string) {
    this.#gl = gl;
    this.#program = new Program(gl, colorCode + starCode + shader, fragmentCode);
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

  /** Draws some sets with their opacity. `look` gives the shader the rest of what it reads. */
  draw(view: View, sets: readonly (readonly [number: number, opacity: number])[], look: (program: Program) => void): void {
    const gl = this.#gl;
    this.#program.use(view);
    gl.uniform1f(this.#program.at("ratio"), gl.drawingBufferWidth / view.width);
    look(this.#program);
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
