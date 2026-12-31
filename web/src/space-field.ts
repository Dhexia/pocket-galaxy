import colorCode from "./color.glsl?raw";
import { FULL_SCREEN, Program } from "./gl.ts";
import type { Eye } from "./space-camera.ts";
import spaceCode from "./space.glsl?raw";
import { ringAround, RINGS } from "./space-marks.ts";
import type { SpacePoints } from "./space-points.ts";
import pointCode from "./space.vert.glsl?raw";

const RING_POINTS = 360;
// What a source adds to the glow of the crowd. With more than so many parsecs in a pixel of the screen,
// the sources come together, and each one gives less.
const [LIGHT, CROWDED] = [0.016, 3];

const POINT = `
in vec3 color;
out vec4 light;
void main() {
  light = vec4(color * smoothstep(0.5, 0.2, length(gl_PointCoord - 0.5)), 1.0);
}`;

const RING = `
in vec3 place;
void main() {
  gl_Position = positionOf(place);
}`;

// A ring fades out around a visitor who comes inside it.
const LINE = `
uniform float far, radius;
out vec4 light;
void main() {
  light = vec4(0.25 * min(1.0, far / radius));
}`;

// The sum has no limit, and the screen has one. The power keeps the faint outskirts visible, and to change
// only the light, not its colour, keeps the bright middle from turning white.
const EXPOSE = `
uniform sampler2D lights;
out vec4 result;
void main() {
  vec3 sum = texelFetch(lights, ivec2(gl_FragCoord.xy), 0).rgb;
  float most = max(max(sum.r, sum.g), max(sum.b, 1e-6));
  vec3 background = vec3(0.020, 0.020, 0.031);
  result = vec4(background + sum / most * pow(1.0 - exp(-most), 0.9), 1.0);
}`;

/** The numbers that a program reads for each vertex. */
type Input = readonly [name: string, data: ArrayBufferView<ArrayBuffer>, size: number, type: number];

interface PointSet {
  readonly layout: WebGLVertexArrayObject;
  readonly count: number;
}

/** Whether the browser can hold the places of the sources, and the graphics card add up their light. */
export const canDrawSpace = (gl: WebGL2RenderingContext): boolean =>
  "Float16Array" in globalThis
  && ["EXT_color_buffer_float", "EXT_color_buffer_half_float"].some((name) => gl.getExtension(name) !== null);

/** The sources around the Sun, as points whose lights add up, and the rings that give the scale. */
export class SpaceField {
  readonly #gl: WebGL2RenderingContext;
  readonly #points: Program;
  readonly #rings: Program;
  readonly #expose: Program;
  readonly #sets: PointSet[] = [];
  readonly #ringLayouts: readonly WebGLVertexArrayObject[];
  readonly #lights: WebGLTexture;
  readonly #frame: WebGLFramebuffer;
  #size = "";

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#points = new Program(gl, colorCode + spaceCode + pointCode, POINT);
    this.#rings = new Program(gl, spaceCode + RING, LINE);
    this.#expose = new Program(gl, FULL_SCREEN, EXPOSE);
    this.#ringLayouts = RINGS.map((radius) => {
      const places = new Float32Array(ringAround(radius, RING_POINTS).flat());
      return this.#layout(this.#rings, [["place", places, 3, gl.FLOAT]]);
    });
    this.#lights = gl.createTexture();
    this.#frame = gl.createFramebuffer();
  }

  /** Keeps a sample on the graphics card. */
  fill(slot: number, { places, looks }: SpacePoints): void {
    const { HALF_FLOAT, UNSIGNED_BYTE } = this.#gl;
    const layout = this.#layout(this.#points, [["place", places, 3, HALF_FLOAT], ["look", looks, 2, UNSIGNED_BYTE]]);
    this.#sets[slot] = { layout, count: looks.length / 2 };
  }

  /** Draws the first samples of so many sources. The image keeps its light, whatever their number. */
  draw(eye: Eye, samples: number, sources: number): void {
    const gl = this.#gl;
    this.#fit();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frame);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.#addPoints(eye, this.#sets.slice(0, samples), sources);
    this.#addRings(eye);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.#expose.use(eye.view);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#lights);
    gl.uniform1i(this.#expose.at("lights"), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #addPoints({ far, view }: Eye, sets: readonly PointSet[], sources: number): void {
    const gl = this.#gl;
    const drawn = sets.reduce((sum, { count }) => sum + count, 0);
    this.#points.use(view);
    gl.uniform1f(this.#points.at("far"), far);
    gl.uniform1f(this.#points.at("ratio"), gl.drawingBufferWidth / view.width);
    gl.uniform1f(this.#points.at("share"), sources / drawn);
    gl.uniform1f(this.#points.at("light"), LIGHT * Math.min(1, (CROWDED * view.scale) / far));
    for (const { layout, count } of sets) {
      gl.bindVertexArray(layout);
      gl.drawArrays(gl.POINTS, 0, count);
    }
  }

  #addRings({ far, view }: Eye): void {
    const gl = this.#gl;
    this.#rings.use(view);
    gl.uniform1f(this.#rings.at("far"), far);
    RINGS.forEach((radius, i) => {
      gl.uniform1f(this.#rings.at("radius"), radius);
      gl.bindVertexArray(this.#ringLayouts[i]);
      gl.drawArrays(gl.LINE_LOOP, 0, RING_POINTS);
    });
  }

  #layout(program: Program, inputs: readonly Input[]): WebGLVertexArrayObject {
    const gl = this.#gl;
    const layout = gl.createVertexArray();
    gl.bindVertexArray(layout);
    for (const [name, data, size, type] of inputs) {
      const place = program.input(name);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, size, type, false, 0, 0);
    }
    gl.bindVertexArray(null);
    return layout;
  }

  /** Gives the lights the size of the screen. */
  #fit(): void {
    const gl = this.#gl;
    const size = `${gl.drawingBufferWidth} ${gl.drawingBufferHeight}`;
    if (size === this.#size) return;
    this.#size = size;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#lights);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, gl.drawingBufferWidth, gl.drawingBufferHeight, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.#lights, 0);
  }
}
