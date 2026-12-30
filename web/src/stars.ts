import colorCode from "./color.glsl?raw";
import { Program } from "./gl.ts";
import fragmentCode from "./stars.frag.glsl?raw";
import vertexCode from "./stars.vert.glsl?raw";
import type { View } from "./view.ts";

export interface Stars {
  /** Three values each: unit vector, then magnitude, colour byte and distance layer. */
  readonly directions: Float32Array<ArrayBuffer>;
  readonly looks: Float32Array<ArrayBuffer>;
}

/** The brightest sources, one point each. */
export class StarField {
  readonly #gl: WebGL2RenderingContext;
  readonly #program: Program;
  readonly #layout: WebGLVertexArrayObject;
  readonly #count: number;

  constructor(gl: WebGL2RenderingContext, { directions, looks }: Stars) {
    this.#gl = gl;
    this.#program = new Program(gl, colorCode + vertexCode, fragmentCode);
    this.#layout = gl.createVertexArray();
    this.#count = looks.length / 3;
    gl.bindVertexArray(this.#layout);
    for (const [name, data] of [["direction", directions], ["look", looks]] as const) {
      const place = this.#program.input(name);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
  }

  draw(view: View, limit: number): void {
    const gl = this.#gl;
    this.#program.use(view);
    gl.uniform1f(this.#program.at("limit"), limit);
    gl.uniform1f(this.#program.at("ratio"), gl.drawingBufferWidth / view.width);
    gl.bindVertexArray(this.#layout);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, this.#count);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}
