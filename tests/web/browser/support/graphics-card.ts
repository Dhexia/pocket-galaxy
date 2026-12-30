import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

const CODE = readFileSync(new URL("../../../../web/src/healpix.glsl", import.meta.url), "utf8");

/** Integers that the graphics card computes for each direction, with the code of the map. */
async function onCard(page: Page, directions: Float32Array, outputs: Record<string, 1 | 4>, body: string): Promise<Int32Array> {
  const names = Object.keys(outputs);
  const program = `#version 300 es
    precision highp float;
    precision highp int;
    in vec3 direction;
    ${names.map((name) => `flat out ${outputs[name] === 1 ? "int" : "ivec4"} ${name};`).join("\n")}
    ${CODE}
    void main() {
      ${body}
      gl_Position = vec4(0.0);
    }`;
  const each = Object.values(outputs).reduce<number>((sum, size) => sum + size, 0);
  // Typed arrays do not cross to the page, but text does.
  const input = Buffer.from(directions.buffer).toString("base64");
  const output = await page.evaluate(
    ([vertexCode, text, names, each]) => {
      const points = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
      const gl = document.createElement("canvas").getContext("webgl2")!;
      const card = gl.createProgram();
      const empty = "#version 300 es\nvoid main() {}";
      for (const [type, code] of [[gl.VERTEX_SHADER, vertexCode], [gl.FRAGMENT_SHADER, empty]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, code);
        gl.compileShader(shader);
        gl.attachShader(card, shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)!);
      }
      gl.transformFeedbackVaryings(card, names, gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(card);
      gl.useProgram(card);

      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
      const place = gl.getAttribLocation(card, "direction");
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);

      const count = points.length / 12;
      const found = new Int32Array(count * each);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, gl.createBuffer());
      gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, found.byteLength, gl.STATIC_READ);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.endTransformFeedback();
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, found);
      return Array.from(found);
    },
    [program, input, names, each] as const,
  );
  return Int32Array.from(output);
}

/** The pixel of each direction. */
export const pixelsOnCard = (page: Page, level: number, directions: Float32Array): Promise<Int32Array> =>
  onCard(page, directions, { pixel: 1 }, `pixel = pixelAt(${2 ** level}, direction);`);

/** The four pixels around each direction, then their weights in millionths. */
export const pixelsAroundOnCard = (page: Page, level: number, directions: Float32Array): Promise<Int32Array> =>
  onCard(page, directions, { around: 4, parts: 4 }, `
    int pixels[4];
    vec4 weights = pixelsAround(${2 ** level}, direction, 1.0, pixels);
    around = ivec4(pixels[0], pixels[1], pixels[2], pixels[3]);
    parts = ivec4(round(1e6 * weights));`);
