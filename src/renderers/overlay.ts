import type { CosmicElement, CosmicRenderer } from "./types";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import overlayMaskFrag from "../shaders/overlay-mask.frag";

const MAX_ELEMENTS = 64;

function wrapUserShader(shaderBody: string): string {
  // The user shader may define helper functions before main().
  // We need to:
  // 1. Extract everything before void main() as top-level helpers
  // 2. Convert void main() { ... } into cosmicShader() { ... }
  const mainMatch = shaderBody.match(/void\s+main\s*\(\s*\)\s*\{/);
  let helpers = "";
  let mainBody = shaderBody;

  if (mainMatch && mainMatch.index !== undefined) {
    helpers = shaderBody.slice(0, mainMatch.index);
    mainBody = shaderBody.slice(mainMatch.index);
  }

  // Replace void main() with cosmicShader function signature
  // and inject uniform remapping at the top of the function body
  const transformed = mainBody
    .replace(/void\s+main\s*\(\s*\)/, "vec4 cosmicShader(vec2 uv, vec2 cs_resolution, float cs_time, vec2 cs_mouse)")
    .replace(/\{/, `{\n  vec2 u_resolution = cs_resolution;\n  float u_time = cs_time;\n  vec2 u_mouse = cs_mouse;\n  vec4 _fragColor;\n`)
    .replace(/gl_FragColor\s*=/g, "_fragColor =");

  // Add return statement before the closing brace
  const lastBrace = transformed.lastIndexOf("}");
  const withReturn = transformed.slice(0, lastBrace) + "  return _fragColor;\n}";

  const wrapper = helpers + "\n" + withReturn;
  // Replace the dummy cosmicShader stub with the real one
  return overlayMaskFrag.replace(
    /vec4 cosmicShader\(vec2 uv, vec2 res, float t, vec2 m\) \{ return vec4\(0\.0\); \}/,
    wrapper
  );
}

export class OverlayRenderer implements CosmicRenderer {
  private gl!: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private quad!: WebGLVertexArrayObject;
  private styleEl: HTMLStyleElement | null = null;

  constructor(private shaderSource: string) {}

  init(container: HTMLElement, gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): void {
    this.gl = gl;
    const fragSource = wrapUserShader(this.shaderSource);
    this.program = createProgram(gl, quadVert, fragSource);
    this.quad = createFullscreenQuad(gl);

    this.styleEl = document.createElement("style");
    this.styleEl.textContent = ".cosmic, .cosmic-text, .cosmic-border { background: transparent !important; }";
    document.head.appendChild(this.styleEl);

    canvas.style.position = "fixed";
    canvas.style.top = "0";
    canvas.style.left = "0";
    canvas.style.width = "100vw";
    canvas.style.height = "100vh";
    canvas.style.zIndex = "-1";
    canvas.style.pointerEvents = "none";
    container.prepend(canvas);
  }

  render(
    elements: CosmicElement[],
    time: number,
    mouse: [number, number],
    outputFramebuffer: WebGLFramebuffer | null,
    customUniforms?: Record<string, import("../core/shader-program").UniformValue>
  ): void {
    const gl = this.gl;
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

    const count = Math.min(elements.length, MAX_ELEMENTS);
    const dpr = window.devicePixelRatio || 1;
    for (let i = 0; i < count; i++) {
      const r = elements[i].rect;
      const loc = gl.getUniformLocation(this.program, `u_rects[${i}]`);
      if (loc) gl.uniform4f(loc, r.left * dpr, r.top * dpr, r.width * dpr, r.height * dpr);
      const rLoc = gl.getUniformLocation(this.program, `u_radii[${i}]`);
      if (rLoc) gl.uniform1f(rLoc, elements[i].borderRadius * dpr);
    }

    const countLoc = gl.getUniformLocation(this.program, "u_elementCount");
    if (countLoc) gl.uniform1i(countLoc, count);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    drawFullscreenQuad(gl, this.quad);
    gl.disable(gl.BLEND);
  }

  destroy(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.quad);
    this.styleEl?.remove();
  }
}
