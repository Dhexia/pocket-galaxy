import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

const CODE = readFileSync(new URL("../../../../web/src/healpix.glsl", import.meta.url), "utf8");

/** The pixel of each direction, computed by the graphics card with the code of the map. */
export async function pixelsOnCard(page: Page, level: number, directions: Float32Array): Promise<Int32Array> {
  const program = `#version 300 es
    precision highp float;
    precision highp int;
    in vec3 direction;
    flat out int pixel;
    ${CODE}
    void main() {
      pixel = pixelAt(${2 ** level}, direction);
      gl_Position = vec4(0.0);
    }`;
  // Typed arrays do not cross to the page, but text does.
  const input = Buffer.from(directions.buffer).toString("base64");
  const output = await page.evaluate(
    ([vertexCode, text]) => {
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
      gl.transformFeedbackVaryings(card, ["pixel"], gl.SEPARATE_ATTRIBS);
      gl.linkProgram(card);
      gl.useProgram(card);

      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
      const place = gl.getAttribLocation(card, "direction");
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);

      const found = new Int32Array(points.length / 12);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, gl.createBuffer());
      gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, found.byteLength, gl.STATIC_READ);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, found.length);
      gl.endTransformFeedback();
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, found);
      return Array.from(found);
    },
    [program, input] as const,
  );
  return Int32Array.from(output);
}
