import type { CosmicElement, CosmicRenderer } from "./types";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import compositeFrag from "../shaders/canvas-api-composite.frag";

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
 * Matches the pattern from the WICG html-in-canvas WebGL example:
 * - Single canvas with layoutsubtree
 * - texElementImage2D called in onpaint (only when elements change)
 * - Normal requestAnimationFrame rendering loop
 * - Renders directly to the output framebuffer (no intermediate FBOs)
 */
export class CanvasAPIRenderer implements CosmicRenderer {
  private gl!: WebGL2RenderingContext;
  private canvas!: HTMLCanvasElement;
  private container!: HTMLElement;
  private program!: WebGLProgram;
  private quad!: WebGLVertexArrayObject;
  private elementTextures: WebGLTexture[] = [];
  private texturesReady = false;
  private elementCount = 0;
  private maskStyle: HTMLStyleElement | null = null;
  private maskWrapper: HTMLDivElement | null = null;

  constructor(private shaderSource: string) {}

  init(container: HTMLElement, gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): void {
    this.gl = gl;
    this.canvas = canvas;
    this.container = container;

    const fragSource = wrapUserShader(this.shaderSource);
    this.program = createProgram(gl, quadVert, fragSource);
    this.quad = createFullscreenQuad(gl);

    // Set layoutsubtree — children participate in layout + hit testing.
    // The IDL defines `layoutSubtree` as a reflected boolean property.
    // The WICG example uses layoutsubtree="true" in HTML.
    (canvas as any).layoutSubtree = true;
    canvas.setAttribute("layoutsubtree", "true");

    // texElementImage2D requires a DIRECT child of the canvas, and the
    // texture maps to fullscreen UVs. The wrapper must span the full canvas
    // so the mask aligns 1:1 with the shader output. The original layout
    // centering (max-width, margin, etc.) goes on an inner div.
    this.maskWrapper = document.createElement("div");
    this.maskWrapper.className = "cosmic-mask-wrapper";
    this.maskWrapper.style.cssText = `
      position: absolute; top: 0; left: 0;
      width: 100%; height: 100%;
      overflow-y: auto; overflow-x: hidden;
    `;

    // Preserve the container's layout styles on an inner div
    const layoutInner = document.createElement("div");
    layoutInner.className = "cosmic-mask-layout";
    const containerStyle = getComputedStyle(container);
    layoutInner.style.cssText = `
      display: ${containerStyle.display};
      flex-direction: ${containerStyle.flexDirection};
      gap: ${containerStyle.gap};
      max-width: ${containerStyle.maxWidth};
      margin: ${containerStyle.margin};
      padding: ${containerStyle.padding};
      min-height: 100vh;
    `;

    while (container.firstChild) {
      if (container.firstChild !== canvas) {
        layoutInner.appendChild(container.firstChild);
      } else {
        const next = container.firstChild.nextSibling;
        if (next) layoutInner.appendChild(next);
        else break;
      }
    }
    this.maskWrapper.appendChild(layoutInner);
    canvas.appendChild(this.maskWrapper);
    container.prepend(canvas);

    // Canvas covers the viewport
    canvas.style.width = "100vw";
    canvas.style.height = "100vh";
    canvas.style.display = "block";
    canvas.style.position = "fixed";
    canvas.style.top = "0";
    canvas.style.left = "0";

    // Inject CSS so cosmic elements create the right alpha mask for texElementImage2D.
    // .cosmic        → full white fill (shapes, divs)
    // .cosmic-text   → white text on transparent bg (text glyphs = alpha mask)
    // .cosmic-border → (future) border-only fill
    // With layoutsubtree, the canvas WebGL output replaces the visual rendering.
    this.maskStyle = document.createElement("style");
    this.maskStyle.textContent = `
      canvas[layoutsubtree="true"] .cosmic {
        background: white !important;
      }
      canvas[layoutsubtree="true"] .cosmic-text {
        background: transparent !important;
        color: white !important;
        -webkit-text-fill-color: white !important;
      }
      canvas[layoutsubtree="true"] .cosmic-text > * {
        background: transparent !important;
        color: white !important;
        -webkit-text-fill-color: white !important;
        mix-blend-mode: normal !important;
      }
    `;
    document.head.appendChild(this.maskStyle);

    // Flip Y for texElementImage2D (like the WICG example)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    // Allocate a single mask texture — we upload the layout container
    // (direct child of canvas) as one texture, not individual elements.
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.elementTextures.push(tex);

    // Detect available APIs
    const hasOnpaint = "onpaint" in canvas;
    const hasRequestPaint = typeof (canvas as any).requestPaint === "function";
    const hasTexElement = typeof (gl as any).texElementImage2D === "function";
    // console.log("[cosmic-modern] API detection:", {
    //   layoutSubtree: (canvas as any).layoutSubtree,
    //   onpaint: hasOnpaint,
    //   requestPaint: hasRequestPaint,
    //   texElementImage2D: hasTexElement,
    //   wrapper: this.maskWrapper,
    // });

    // Try both callback styles — property assignment AND addEventListener.
    // The WICG IDL defines onpaint as EventHandler, so 'paint' event should work.
    const handlePaint = () => {
      // console.log("[cosmic-modern] paint event fired!");
      this.uploadElementTextures();
    };

    if (hasOnpaint) {
      (canvas as any).onpaint = handlePaint;
    }
    canvas.addEventListener("paint", handlePaint as EventListener);

    // Request initial paint. The WICG example does this after onload.
    if (hasRequestPaint) {
      // Defer to next frame to match the WICG example pattern (after load)
      requestAnimationFrame(() => {
        (canvas as any).requestPaint();
        // console.log("[cosmic-modern] requestPaint() called");
      });
    } else {
      // If requestPaint doesn't exist, try uploading directly
      // console.warn("[cosmic-modern] requestPaint not available, uploading directly");
      requestAnimationFrame(() => this.uploadElementTextures());
    }
  }

  /** Upload the wrapper div as a single mask texture. Called from onpaint. */
  private uploadElementTextures(): void {
    const gl = this.gl;

    if (!this.maskWrapper) {
      // console.warn("[cosmic-modern] No mask wrapper — skipping texture upload");
      return;
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.elementTextures[0]);
    try {
      (gl as any).texElementImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE,
        this.maskWrapper
      );
      this.elementCount = 1;
      this.texturesReady = true;
      // console.log("[cosmic-modern] texElementImage2D succeeded on wrapper");
    } catch (e) {
      // console.warn("[cosmic-modern] texElementImage2D failed:", e);
    }
  }

  render(
    _elements: CosmicElement[],
    time: number,
    mouse: [number, number],
    outputFramebuffer: WebGLFramebuffer | null,
    customUniforms?: Record<string, import("../core/shader-program").UniformValue>
  ): void {
    const gl = this.gl;

    // Request paint for next frame (if elements changed, onpaint will fire
    // and update textures before the next render)
    (this.canvas as any).requestPaint?.();

    gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    setUniforms(gl, this.program, {
      u_resolution: [gl.canvas.width, gl.canvas.height] as [number, number],
      u_time: time,
      u_mouse: mouse,
    });

    if (customUniforms) setUniforms(gl, this.program, customUniforms);

    const count = this.texturesReady ? this.elementCount : 0;
    for (let i = 0; i < count; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.elementTextures[i]);
      setUniformInt(gl, this.program, `u_element${i}`, i);
    }

    const countLoc = gl.getUniformLocation(this.program, "u_elementCount");
    if (countLoc) gl.uniform1i(countLoc, count);

    drawFullscreenQuad(gl, this.quad);
  }

  destroy(): void {
    (this.canvas as any).onpaint = null;
    this.maskStyle?.remove();
    this.maskStyle = null;

    // Unwrap children from maskWrapper > layoutInner back to container
    if (this.maskWrapper) {
      const layoutInner = this.maskWrapper.querySelector(".cosmic-mask-layout");
      if (layoutInner) {
        while (layoutInner.firstChild) {
          this.container.appendChild(layoutInner.firstChild);
        }
      }
      this.maskWrapper.remove();
      this.maskWrapper = null;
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
