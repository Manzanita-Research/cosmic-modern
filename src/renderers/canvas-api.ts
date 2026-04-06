import type { CosmicElement, CosmicRenderer } from "./types";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import compositeFrag from "../shaders/canvas-api-composite.frag";

const MAX_ELEMENTS = 8;

// Simple passthrough shader to blit an FBO to screen
const blitFrag = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_input;
void main() {
  fragColor = texture(u_input, v_uv);
}`;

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
 * Requires chrome://flags/#canvas-draw-element in Chrome Canary.
 *
 * Uses an intermediate FBO to avoid feedback loops: element textures
 * are uploaded from canvas children, so rendering directly to the
 * canvas's default framebuffer while reading those textures creates
 * a circular dependency. We render to an intermediate FBO first,
 * then blit to the output.
 */
export class CanvasAPIRenderer implements CosmicRenderer {
  private gl!: WebGL2RenderingContext;
  private canvas!: HTMLCanvasElement;
  private container!: HTMLElement;
  private program!: WebGLProgram;
  private blitProgram!: WebGLProgram;
  private quad!: WebGLVertexArrayObject;
  private elementTextures: WebGLTexture[] = [];
  private paintReady = false;
  private pendingElements: CosmicElement[] = [];
  private uploadedCount = 0;

  // Intermediate FBO to break feedback loop
  private intermediateFBO: WebGLFramebuffer | null = null;
  private intermediateTexture: WebGLTexture | null = null;
  private fboWidth = 0;
  private fboHeight = 0;

  constructor(private shaderSource: string) {}

  init(container: HTMLElement, gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): void {
    this.gl = gl;
    this.canvas = canvas;
    this.container = container;

    const fragSource = wrapUserShader(this.shaderSource);
    this.program = createProgram(gl, quadVert, fragSource);
    this.blitProgram = createProgram(gl, quadVert, blitFrag);
    this.quad = createFullscreenQuad(gl);

    // Set layoutsubtree — this opts children into layout
    canvas.setAttribute("layoutsubtree", "");

    // Move ALL of container's children into the canvas as direct children
    while (container.firstChild) {
      if (container.firstChild !== canvas) {
        canvas.appendChild(container.firstChild);
      } else {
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

    // Paint event: upload element textures (draw happens in render())
    (canvas as any).onpaint = () => {
      this.paintReady = true;
      this.uploadElementTextures();
    };

    (canvas as any).requestPaint?.();
  }

  private ensureIntermediateFBO(width: number, height: number): void {
    if (this.fboWidth === width && this.fboHeight === height) return;
    const gl = this.gl;

    if (this.intermediateFBO) gl.deleteFramebuffer(this.intermediateFBO);
    if (this.intermediateTexture) gl.deleteTexture(this.intermediateTexture);

    this.intermediateTexture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.intermediateTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.intermediateFBO = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.intermediateFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.intermediateTexture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.fboWidth = width;
    this.fboHeight = height;
  }

  private uploadElementTextures(): void {
    const gl = this.gl;
    const elements = this.pendingElements;
    const count = Math.min(elements.length, MAX_ELEMENTS);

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
    this.uploadedCount = count;
  }

  render(
    elements: CosmicElement[],
    time: number,
    mouse: [number, number],
    outputFramebuffer: WebGLFramebuffer | null
  ): void {
    this.pendingElements = elements;
    (this.canvas as any).requestPaint?.();

    const gl = this.gl;
    const w = gl.canvas.width;
    const h = gl.canvas.height;

    // Step 1: Render shader + element masking to intermediate FBO
    // This avoids feedback loops from element textures referencing
    // the canvas's own backbuffer
    this.ensureIntermediateFBO(w, h);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.intermediateFBO);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    setUniforms(gl, this.program, {
      u_resolution: [w, h] as [number, number],
      u_time: time,
      u_mouse: mouse,
    });

    const count = this.paintReady ? this.uploadedCount : 0;
    for (let i = 0; i < count; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.elementTextures[i]);
      setUniformInt(gl, this.program, `u_element${i}`, i);
    }

    const countLoc = gl.getUniformLocation(this.program, "u_elementCount");
    if (countLoc) gl.uniform1i(countLoc, count);

    drawFullscreenQuad(gl, this.quad);

    // Unbind all element textures before blitting — Chrome detects
    // feedback loops conservatively if textures from canvas children
    // are still bound while rendering to any related framebuffer
    for (let i = 0; i < MAX_ELEMENTS; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    // Step 2: Blit intermediate result to output framebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
    gl.viewport(0, 0, w, h);

    gl.useProgram(this.blitProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.intermediateTexture);
    setUniformInt(gl, this.blitProgram, "u_input", 0);

    drawFullscreenQuad(gl, this.quad);
  }

  destroy(): void {
    (this.canvas as any).onpaint = null;

    // Move children back from canvas to container
    while (this.canvas.firstChild) {
      this.container.appendChild(this.canvas.firstChild);
    }

    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteProgram(this.blitProgram);
    gl.deleteVertexArray(this.quad);
    if (this.intermediateFBO) gl.deleteFramebuffer(this.intermediateFBO);
    if (this.intermediateTexture) gl.deleteTexture(this.intermediateTexture);
    for (const tex of this.elementTextures) {
      gl.deleteTexture(tex);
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
