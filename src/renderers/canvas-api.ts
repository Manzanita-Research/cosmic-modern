import type { CosmicElement, CosmicRenderer } from "./types";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import compositeFrag from "../shaders/canvas-api-composite.frag";

const MAX_ELEMENTS = 16;

function wrapUserShader(shaderBody: string): string {
  const mainMatch = shaderBody.match(/void\s+main\s*\(\s*\)\s*\{/);
  let helpers = "";
  let mainBody = shaderBody;

  if (mainMatch && mainMatch.index !== undefined) {
    helpers = shaderBody.slice(0, mainMatch.index);
    mainBody = shaderBody.slice(mainMatch.index);
  }

  const transformed = mainBody
    .replace(/void\s+main\s*\(\s*\)/, "vec4 cosmicShader(vec2 uv, vec2 cs_resolution, float cs_time, vec2 cs_mouse)")
    .replace(/\{/, `{\n  vec2 u_resolution = cs_resolution;\n  float u_time = cs_time;\n  vec2 u_mouse = cs_mouse;\n  vec4 _fragColor;\n`)
    .replace(/gl_FragColor\s*=/g, "_fragColor =");

  const lastBrace = transformed.lastIndexOf("}");
  const withReturn = transformed.slice(0, lastBrace) + "  return _fragColor;\n}";

  const wrapper = helpers + "\n" + withReturn;
  return compositeFrag.replace(
    /vec4 cosmicShader\(vec2 uv, vec2 res, float t, vec2 m\) \{ return vec4\(0\.0\); \}/,
    wrapper
  );
}

/**
 * Canvas API Renderer — uses the HTML-in-Canvas API (Chrome Canary).
 *
 * Requires chrome://flags/#canvas-draw-element to be enabled.
 *
 * Key constraints from the WICG spec:
 * - Elements drawn via texElementImage2D must be DIRECT children of the canvas
 * - Must wait for the `paint` event before calling texElementImage2D
 * - Use canvas.requestPaint() to trigger paint events each frame
 */
export class CanvasAPIRenderer implements CosmicRenderer {
  private gl!: WebGL2RenderingContext;
  private canvas!: HTMLCanvasElement;
  private container!: HTMLElement;
  private program!: WebGLProgram;
  private quad!: WebGLVertexArrayObject;
  private elementTextures: WebGLTexture[] = [];
  private paintReady = false;
  private pendingElements: CosmicElement[] = [];

  constructor(private shaderSource: string) {}

  init(container: HTMLElement, gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): void {
    this.gl = gl;
    this.canvas = canvas;
    this.container = container;

    const fragSource = wrapUserShader(this.shaderSource);
    this.program = createProgram(gl, quadVert, fragSource);
    this.quad = createFullscreenQuad(gl);

    // Set layoutsubtree — this opts children into layout
    canvas.setAttribute("layoutsubtree", "");

    // Move ALL of container's children into the canvas as direct children
    // The spec requires drawn elements to be direct children of the canvas
    while (container.firstChild) {
      if (container.firstChild !== canvas) {
        canvas.appendChild(container.firstChild);
      } else {
        // Skip the canvas itself if it's already in the container
        const next = container.firstChild.nextSibling;
        if (next) canvas.appendChild(next);
        else break;
      }
    }
    container.prepend(canvas);

    // Canvas covers the viewport
    canvas.style.width = "100vw";
    canvas.style.height = "100vh";
    canvas.style.display = "block";
    canvas.style.position = "fixed";
    canvas.style.top = "0";
    canvas.style.left = "0";

    // Pre-allocate element textures
    for (let i = 0; i < MAX_ELEMENTS; i++) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.elementTextures.push(tex);
    }

    // Listen for the paint event — only then can we call texElementImage2D
    (canvas as any).onpaint = () => {
      this.paintReady = true;
      this.renderInternal();
    };

    // Request the first paint
    (canvas as any).requestPaint?.();
  }

  render(
    elements: CosmicElement[],
    time: number,
    mouse: [number, number],
    outputFramebuffer: WebGLFramebuffer | null
  ): void {
    // Store latest state for when paint fires
    this.pendingElements = elements;
    this._time = time;
    this._mouse = mouse;
    this._outputFBO = outputFramebuffer;

    // Request a paint event for this frame
    (this.canvas as any).requestPaint?.();

    // If paint hasn't fired yet, just render the shader without element masking
    if (!this.paintReady) {
      this.renderShaderOnly(time, mouse, outputFramebuffer);
    }
  }

  private _time = 0;
  private _mouse: [number, number] = [0, 0];
  private _outputFBO: WebGLFramebuffer | null = null;

  private renderShaderOnly(time: number, mouse: [number, number], outputFBO: WebGLFramebuffer | null): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, outputFBO);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    setUniforms(gl, this.program, {
      u_resolution: [gl.canvas.width, gl.canvas.height] as [number, number],
      u_time: time,
      u_mouse: mouse,
    });

    const countLoc = gl.getUniformLocation(this.program, "u_elementCount");
    if (countLoc) gl.uniform1i(countLoc, 0);

    drawFullscreenQuad(gl, this.quad);
  }

  private renderInternal(): void {
    const gl = this.gl;
    const elements = this.pendingElements;
    const count = Math.min(elements.length, MAX_ELEMENTS);

    // Upload each .cosmic element as a texture via texElementImage2D
    for (let i = 0; i < count; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.elementTextures[i]);
      try {
        (gl as any).texElementImage2D(
          gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE,
          elements[i].el
        );
      } catch (e) {
        console.warn(`texElementImage2D failed for element ${i}:`, e);
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this._outputFBO);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    setUniforms(gl, this.program, {
      u_resolution: [gl.canvas.width, gl.canvas.height] as [number, number],
      u_time: this._time,
      u_mouse: this._mouse,
    });

    for (let i = 0; i < count; i++) {
      setUniformInt(gl, this.program, `u_elements[${i}]`, i);
    }

    const countLoc = gl.getUniformLocation(this.program, "u_elementCount");
    if (countLoc) gl.uniform1i(countLoc, count);

    drawFullscreenQuad(gl, this.quad);
  }

  destroy(): void {
    (this.canvas as any).onpaint = null;

    // Move children back from canvas to container before removing canvas
    while (this.canvas.firstChild) {
      this.container.appendChild(this.canvas.firstChild);
    }

    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.quad);
    for (const tex of this.elementTextures) {
      this.gl.deleteTexture(tex);
    }
  }
}

/** Feature-detect Canvas API support. */
export function isCanvasAPIAvailable(): boolean {
  try {
    const testCanvas = document.createElement("canvas");
    const gl = testCanvas.getContext("webgl2");
    return gl !== null && typeof (gl as any).texElementImage2D === "function";
  } catch {
    return false;
  }
}
