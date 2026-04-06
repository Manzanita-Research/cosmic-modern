import type { CosmicElement, CosmicRenderer } from "./types";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import compositeFrag from "../shaders/canvas-api-composite.frag";

const MAX_ELEMENTS = 8;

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
 * Two-canvas architecture to eliminate WebGL feedback loops:
 *
 * Chrome's feedback detection flags any draw call that reads from
 * textures "connected to" the canvas surface — even through an
 * intermediate FBO, even via blitFramebuffer. The connection is
 * established by texElementImage2D: it marks the texture as derived
 * from the canvas's child elements, and Chrome conservatively treats
 * any subsequent draw to that canvas (or its associated FBOs) as a
 * feedback loop.
 *
 * The fix: use a separate "source" canvas that holds the HTML children
 * and provides texElementImage2D, while the main "render" canvas does
 * all WebGL drawing. The two canvases share no surface, so Chrome's
 * feedback detection has nothing to flag.
 *
 * This matches the pattern in the WICG html-in-canvas WebGL example,
 * where texElementImage2D is called on the same canvas that holds the
 * children, and rendering is straightforward — no circular dependency.
 */
export class CanvasAPIRenderer implements CosmicRenderer {
  private gl!: WebGL2RenderingContext;
  private canvas!: HTMLCanvasElement;
  private sourceCanvas!: HTMLCanvasElement;
  private sourceGL!: WebGL2RenderingContext;
  private container!: HTMLElement;
  private program!: WebGLProgram;
  private quad!: WebGLVertexArrayObject;
  private elementTextures: WebGLTexture[] = [];
  private paintReady = false;
  private pendingElements: CosmicElement[] = [];
  private uploadedCount = 0;

  /**
   * Pixel buffers used to transfer texture data between the source
   * canvas (where texElementImage2D lives) and the render canvas
   * (where the shader runs). We read pixels from the source GL
   * context and upload them to the render GL context each frame.
   */
  private transferBuffers: Uint8Array[] = [];
  private transferSizes: { width: number; height: number }[] = [];

  constructor(private shaderSource: string) {}

  init(container: HTMLElement, gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): void {
    this.gl = gl;
    this.canvas = canvas;
    this.container = container;

    const fragSource = wrapUserShader(this.shaderSource);
    this.program = createProgram(gl, quadVert, fragSource);
    this.quad = createFullscreenQuad(gl);

    // Create a separate source canvas for HTML-in-Canvas.
    // This canvas holds the child elements and provides
    // texElementImage2D — it never renders to screen.
    this.sourceCanvas = document.createElement("canvas");
    this.sourceCanvas.setAttribute("layoutsubtree", "");

    // The source canvas needs to be in the DOM for layout to work,
    // but it shouldn't be visible — it's just a layout host.
    this.sourceCanvas.style.position = "fixed";
    this.sourceCanvas.style.top = "0";
    this.sourceCanvas.style.left = "0";
    this.sourceCanvas.style.width = "100vw";
    this.sourceCanvas.style.height = "100vh";
    this.sourceCanvas.style.pointerEvents = "none";
    this.sourceCanvas.style.opacity = "0";
    this.sourceCanvas.style.zIndex = "-1";

    // Move ALL of container's children into the source canvas
    while (container.firstChild) {
      if (container.firstChild !== canvas) {
        this.sourceCanvas.appendChild(container.firstChild);
      } else {
        const next = container.firstChild.nextSibling;
        if (next) this.sourceCanvas.appendChild(next);
        else break;
      }
    }
    container.prepend(canvas);
    container.appendChild(this.sourceCanvas);

    // Source canvas gets its own WebGL2 context for texElementImage2D
    this.sourceGL = this.sourceCanvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
    })!;

    // Render canvas covers the viewport
    canvas.style.width = "100vw";
    canvas.style.height = "100vh";
    canvas.style.display = "block";
    canvas.style.position = "fixed";
    canvas.style.top = "0";
    canvas.style.left = "0";

    // Pre-allocate element textures on the render GL context
    for (let i = 0; i < MAX_ELEMENTS; i++) {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.elementTextures.push(tex);
    }

    // Paint event on the source canvas: upload element textures
    // via texElementImage2D on the source GL context, then read
    // the pixels back so we can transfer them to the render context.
    (this.sourceCanvas as any).onpaint = () => {
      this.paintReady = true;
      this.uploadAndTransferElementTextures();
    };

    (this.sourceCanvas as any).requestPaint?.();
  }

  /**
   * Upload element pixels via texElementImage2D on the source GL
   * context, read them back, and re-upload to the render GL context.
   *
   * This is the core of the two-canvas approach: texElementImage2D
   * only "taints" the source canvas's GL context. The render canvas
   * never calls texElementImage2D, so its textures are clean —
   * no feedback loop.
   */
  private uploadAndTransferElementTextures(): void {
    const srcGL = this.sourceGL;
    const dstGL = this.gl;
    const elements = this.pendingElements;
    const count = Math.min(elements.length, MAX_ELEMENTS);

    // Ensure source canvas matches render canvas size
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (this.sourceCanvas.width !== w) this.sourceCanvas.width = w;
    if (this.sourceCanvas.height !== h) this.sourceCanvas.height = h;

    // We need an FBO on the source context to read back pixels
    const srcTex = srcGL.createTexture()!;
    const srcFBO = srcGL.createFramebuffer()!;

    for (let i = 0; i < count; i++) {
      // Upload element to a texture on the source context
      srcGL.bindTexture(srcGL.TEXTURE_2D, srcTex);
      srcGL.texParameteri(srcGL.TEXTURE_2D, srcGL.TEXTURE_MIN_FILTER, srcGL.LINEAR);
      srcGL.texParameteri(srcGL.TEXTURE_2D, srcGL.TEXTURE_WRAP_S, srcGL.CLAMP_TO_EDGE);
      srcGL.texParameteri(srcGL.TEXTURE_2D, srcGL.TEXTURE_WRAP_T, srcGL.CLAMP_TO_EDGE);
      try {
        (srcGL as any).texElementImage2D(
          srcGL.TEXTURE_2D, 0, srcGL.RGBA, srcGL.RGBA, srcGL.UNSIGNED_BYTE,
          elements[i].el
        );
      } catch (e) {
        console.warn(`texElementImage2D failed for element ${i}:`, e);
        continue;
      }

      // Determine element dimensions from its rect
      const rect = elements[i].rect;
      const dpr = window.devicePixelRatio || 1;
      const elW = Math.round(rect.width * dpr);
      const elH = Math.round(rect.height * dpr);
      if (elW === 0 || elH === 0) continue;

      // Attach the texture to the source FBO and read pixels
      srcGL.bindFramebuffer(srcGL.FRAMEBUFFER, srcFBO);
      srcGL.framebufferTexture2D(
        srcGL.FRAMEBUFFER, srcGL.COLOR_ATTACHMENT0,
        srcGL.TEXTURE_2D, srcTex, 0
      );

      const bufSize = elW * elH * 4;
      if (!this.transferBuffers[i] || this.transferBuffers[i].length !== bufSize) {
        this.transferBuffers[i] = new Uint8Array(bufSize);
      }
      this.transferSizes[i] = { width: elW, height: elH };

      srcGL.viewport(0, 0, elW, elH);
      srcGL.readPixels(0, 0, elW, elH, srcGL.RGBA, srcGL.UNSIGNED_BYTE, this.transferBuffers[i]);
      srcGL.bindFramebuffer(srcGL.FRAMEBUFFER, null);

      // Upload the pixels to the render context's texture
      dstGL.activeTexture(dstGL.TEXTURE0 + i);
      dstGL.bindTexture(dstGL.TEXTURE_2D, this.elementTextures[i]);
      dstGL.texImage2D(
        dstGL.TEXTURE_2D, 0, dstGL.RGBA, elW, elH, 0,
        dstGL.RGBA, dstGL.UNSIGNED_BYTE, this.transferBuffers[i]
      );
    }

    srcGL.deleteTexture(srcTex);
    srcGL.deleteFramebuffer(srcFBO);
    this.uploadedCount = count;
  }

  render(
    elements: CosmicElement[],
    time: number,
    mouse: [number, number],
    outputFramebuffer: WebGLFramebuffer | null
  ): void {
    this.pendingElements = elements;
    (this.sourceCanvas as any).requestPaint?.();

    const gl = this.gl;
    const w = gl.canvas.width;
    const h = gl.canvas.height;

    // Render directly to the output framebuffer. No intermediate FBO
    // needed — the render canvas's textures were populated via
    // texImage2D (plain pixel upload), not texElementImage2D, so
    // Chrome sees no connection to any canvas surface.
    gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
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

    // Unbind element textures
    for (let i = 0; i < MAX_ELEMENTS; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  destroy(): void {
    (this.sourceCanvas as any).onpaint = null;

    // Move children back from source canvas to container
    while (this.sourceCanvas.firstChild) {
      this.container.appendChild(this.sourceCanvas.firstChild);
    }
    this.sourceCanvas.remove();

    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.quad);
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
