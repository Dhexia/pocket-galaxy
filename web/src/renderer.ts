import colorCode from "./color.glsl?raw";
import healpixCode from "./healpix.glsl?raw";
import skyCode from "./sky.frag.glsl?raw";
import starsFragmentCode from "./stars.frag.glsl?raw";
import starsVertexCode from "./stars.vert.glsl?raw";
import type { Exposure } from "./exposure.ts";
import { LAYERS, type Tile } from "./tiles.ts";
import { axesOf, type View } from "./view.ts";

/** One texture holds 16 * 16 tiles of 64 * 64 pixels, 16 layers deep: about 50 MB. */
export const SLOTS = 256;
const SIDE = 1024;
const TILE_SIDE = 64;

export interface Stars {
  /** Three values each: unit vector, then magnitude, colour byte and distance layer. */
  readonly directions: Float32Array<ArrayBuffer>;
  readonly looks: Float32Array<ArrayBuffer>;
}

export interface Scene {
  readonly view: View;
  readonly limit: number;
  readonly exposure: Exposure;
  /** Opacity of each level. */
  readonly shown: readonly number[];
  /** Number, slot and opacity of the tiles in memory. */
  readonly tiles: Iterable<readonly [tile: number, slot: number, opacity: number]>;
}

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
`;
const FULL_SCREEN = `${HEADER}
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

export class Renderer {
  readonly #gl: WebGL2RenderingContext;
  readonly #sky: WebGLProgram;
  readonly #stars: WebGLProgram;
  readonly #starsLayout: WebGLVertexArrayObject;
  readonly #densities: WebGLTexture;
  readonly #colors: WebGLTexture;
  readonly #slots: WebGLTexture;
  readonly #slotRows: number;
  #starCount = 0;

  constructor(gl: WebGL2RenderingContext, levels: readonly number[], firsts: readonly number[], tiles: number) {
    this.#gl = gl;
    this.#sky = this.#program(FULL_SCREEN, HEADER + healpixCode + colorCode + skyCode);
    this.#stars = this.#program(HEADER + colorCode + starsVertexCode, HEADER + starsFragmentCode);
    this.#starsLayout = gl.createVertexArray();
    this.#densities = this.#texture(0, gl.TEXTURE_2D_ARRAY);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R16F, SIDE, SIDE, LAYERS);
    this.#colors = this.#texture(1, gl.TEXTURE_2D_ARRAY);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, SIDE, SIDE, LAYERS);
    this.#slots = this.#texture(2, gl.TEXTURE_2D);
    this.#slotRows = Math.ceil(tiles / 64);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, 64, this.#slotRows);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    gl.useProgram(this.#sky);
    gl.uniform1i(this.#at(this.#sky, "densities"), 0);
    gl.uniform1i(this.#at(this.#sky, "colors"), 1);
    gl.uniform1i(this.#at(this.#sky, "slots"), 2);
    gl.uniform3iv(this.#at(this.#sky, "levels"), levels);
    gl.uniform3iv(this.#at(this.#sky, "firsts"), firsts);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  upload(slot: number, { density, color }: Tile): void {
    const gl = this.#gl;
    const [x, y] = [(slot % 16) * TILE_SIDE, Math.floor(slot / 16) * TILE_SIDE];
    const area = [x, y, 0, TILE_SIDE, TILE_SIDE, LAYERS] as const;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#densities);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, ...area, gl.RED, gl.FLOAT, density);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#colors);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, ...area, gl.RED, gl.UNSIGNED_BYTE, color);
  }

  setStars({ directions, looks }: Stars): void {
    const gl = this.#gl;
    gl.bindVertexArray(this.#starsLayout);
    for (const [name, data] of [["direction", directions], ["look", looks]] as const) {
      const place = gl.getAttribLocation(this.#stars, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
    this.#starCount = looks.length / 3;
  }

  draw({ view, limit, exposure, shown, tiles }: Scene): void {
    const gl = this.#gl;
    const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    const ratio = width / view.width;
    gl.viewport(0, 0, width, height);

    const slots = new Uint8Array(64 * this.#slotRows * 2);
    for (const [tile, slot, opacity] of tiles) {
      slots.set([slot, Math.round(255 * opacity)], 2 * tile);
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.#slots);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, this.#slotRows, gl.RG, gl.UNSIGNED_BYTE, slots);

    for (const program of [this.#sky, this.#stars]) {
      gl.useProgram(program);
      gl.uniformMatrix3fv(this.#at(program, "axes"), false, axesOf(view).flat());
      gl.uniform2f(this.#at(program, "size"), width, height);
      gl.uniform1f(this.#at(program, "scale"), view.scale * ratio);
      gl.uniform1f(this.#at(program, "limit"), limit);
    }
    gl.useProgram(this.#sky);
    gl.uniform3fv(this.#at(this.#sky, "shown"), shown);
    gl.uniform2f(this.#at(this.#sky, "exposure"), exposure.black, exposure.white);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.useProgram(this.#stars);
    gl.uniform1f(this.#at(this.#stars, "ratio"), ratio);
    gl.bindVertexArray(this.#starsLayout);
    gl.enable(gl.BLEND);
    gl.drawArrays(gl.POINTS, 0, this.#starCount);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  #at(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    return this.#gl.getUniformLocation(program, name);
  }

  #texture(unit: number, target: number): WebGLTexture {
    const gl = this.#gl;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, texture);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
  }

  #program(vertexCode: string, fragmentCode: string): WebGLProgram {
    const gl = this.#gl;
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vertexCode], [gl.FRAGMENT_SHADER, fragmentCode]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(program)!.map((shader) => gl.getShaderInfoLog(shader));
      throw new Error(`The graphics card refused a program: ${logs.join(" ")}`);
    }
    return program;
  }
}
