import { axesOf, type View } from "./view.ts";

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
`;

/** Three vertices without any data: a triangle that covers the screen. */
export const FULL_SCREEN = `
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

/** A program of the graphics card, and the places of its variables. */
export class Program {
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;

  constructor(gl: WebGL2RenderingContext, vertexCode: string, fragmentCode: string) {
    this.#gl = gl;
    this.#program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vertexCode], [gl.FRAGMENT_SHADER, fragmentCode]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, HEADER + code);
      gl.compileShader(shader);
      gl.attachShader(this.#program, shader);
    }
    gl.linkProgram(this.#program);
    if (!gl.getProgramParameter(this.#program, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(this.#program)!.map((shader) => gl.getShaderInfoLog(shader));
      throw new Error(`The graphics card refused a program: ${logs.join(" ")}`);
    }
  }

  at(uniform: string): WebGLUniformLocation | null {
    return this.#gl.getUniformLocation(this.#program, uniform);
  }

  input(name: string): number {
    return this.#gl.getAttribLocation(this.#program, name);
  }

  /** Makes this program the current one, for a view of the sky. */
  use(view: View): void {
    const gl = this.#gl;
    const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    gl.useProgram(this.#program);
    gl.uniformMatrix3fv(this.at("axes"), false, axesOf(view).flat());
    gl.uniform2f(this.at("size"), width, height);
    gl.uniform1f(this.at("scale"), (view.scale * width) / view.width);
  }
}
