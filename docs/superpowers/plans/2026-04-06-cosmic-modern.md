# Cosmic Modern Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a library that lets any DOM element use a global WebGL shader as its fill color via `.cosmic` class, with composable post-processing and two renderer backends.

**Architecture:** A `CosmicPipeline` orchestrates a user-provided GLSL shader, a renderer backend (Canvas API or Overlay), and a post-processing chain. The Canvas API renderer uses the new `layoutsubtree`/`texElementImage2D` API (Chrome Canary). The Overlay renderer uses a full-screen canvas behind DOM with `ResizeObserver` position sync. Both share the same shader programs and post-processing infrastructure.

**Tech Stack:** Vite, Bun, TypeScript (vanilla), WebGL2, GLSL

---

## File Map

| File | Responsibility |
|------|---------------|
| `src/core/shader-program.ts` | Compile/link WebGL shader programs, set uniforms |
| `src/core/fullscreen-quad.ts` | Fullscreen quad VAO creation + draw helper |
| `src/core/post-processing.ts` | Ping-pong FBO management, pass chain execution |
| `src/core/element-observer.ts` | MutationObserver + ResizeObserver for .cosmic elements |
| `src/core/pipeline.ts` | `CosmicPipeline` — main entry, render loop, element discovery |
| `src/renderers/types.ts` | `CosmicRenderer` interface + shared types |
| `src/renderers/overlay.ts` | Overlay renderer — full-screen canvas + ResizeObserver |
| `src/renderers/canvas-api.ts` | Canvas API renderer — layoutsubtree + texElementImage2D |
| `src/shaders/quad.vert` | Fullscreen quad vertex shader (shared by all passes) |
| `src/shaders/overlay-mask.frag` | Overlay renderer masking — draw shader inside element rects |
| `src/shaders/canvas-api-composite.frag` | Canvas API compositing — shader color masked by element alpha |
| `src/shaders/iridescence.frag` | Starter shader: thin-film iridescence |
| `src/shaders/plasma.frag` | Starter shader: classic plasma |
| `src/shaders/noise.frag` | Starter shader: simplex noise field |
| `src/shaders/bloom-extract.frag` | Bloom: brightness threshold extraction |
| `src/shaders/blur.frag` | Bloom: directional Gaussian blur |
| `src/shaders/bloom-combine.frag` | Bloom: additive blend with original |
| `src/shaders/interlace.frag` | Post-process: scanline interlace |
| `src/shaders/chromatic.frag` | Post-process: chromatic aberration |
| `src/passes/bloom.ts` | Bloom pass factory (multi-pass internally) |
| `src/passes/interlace.ts` | Interlace pass factory |
| `src/passes/chromatic-aberration.ts` | Chromatic aberration pass factory |
| `src/passes/custom.ts` | Custom pass wrapper |
| `src/glsl.d.ts` | TypeScript declarations for .frag/.vert/.glsl imports |
| `src/index.ts` | Public API exports |
| `demo/index.html` | Demo page with .cosmic elements + controls |
| `demo/demo.ts` | Demo setup, shader swap, renderer toggle |
| `docs/approaches.md` | Blog post log: both approaches compared |

---

### Task 1: Project scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `src/index.ts`
- Create: `src/glsl.d.ts`

- [ ] **Step 1: Initialize the project with Bun**

```bash
bun init -y
```

- [ ] **Step 2: Install dependencies**

```bash
bun add -d vite typescript vite-plugin-glsl
```

- [ ] **Step 3: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "declaration": true,
    "sourceMap": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"]
  },
  "include": ["src/**/*", "demo/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

- [ ] **Step 4: Write `vite.config.ts`**

```ts
import { defineConfig } from "vite";
import glsl from "vite-plugin-glsl";

export default defineConfig({
  plugins: [glsl()],
  build: {
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: "cosmic-modern",
    },
  },
});
```

- [ ] **Step 5: Write placeholder `src/index.ts`**

```ts
export const VERSION = "0.0.1";
```

- [ ] **Step 5b: Write `src/glsl.d.ts`**

TypeScript needs to know that `.frag` and `.vert` imports resolve to strings.

```ts
declare module "*.frag" {
  const value: string;
  export default value;
}

declare module "*.vert" {
  const value: string;
  export default value;
}

declare module "*.glsl" {
  const value: string;
  export default value;
}
```

- [ ] **Step 6: Verify the project builds**

Run: `bunx vite build`
Expected: Build succeeds, `dist/cosmic-modern.js` is created.

- [ ] **Step 7: Verify dev server starts**

Run: `bunx vite --open` (stop with Ctrl+C after confirming it starts)
Expected: Vite dev server starts without errors.

- [ ] **Step 8: Commit**

```bash
git add package.json bun.lock tsconfig.json vite.config.ts src/index.ts src/glsl.d.ts
git commit -m "scaffold vite + bun + typescript project"
```

---

### Task 2: WebGL shader program helpers

**Files:**
- Create: `src/core/shader-program.ts`

- [ ] **Step 1: Write `src/core/shader-program.ts`**

This module compiles vertex + fragment shader source into a linked WebGL program, and provides typed uniform setters.

```ts
export function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to create shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error:\n${log}`);
  }
  return shader;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertSource: string,
  fragSource: string
): WebGLProgram {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSource);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSource);
  const program = gl.createProgram();
  if (!program) throw new Error("Failed to create program");
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Program link error:\n${log}`);
  }
  // Shaders can be detached after linking
  gl.detachShader(program, vert);
  gl.detachShader(program, frag);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  return program;
}

export type UniformValue =
  | number
  | [number, number]
  | [number, number, number]
  | [number, number, number, number]
  | Float32Array;

export function setUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  uniforms: Record<string, UniformValue>
): void {
  for (const [name, value] of Object.entries(uniforms)) {
    const loc = gl.getUniformLocation(program, name);
    if (!loc) continue; // uniform may be optimized out
    if (typeof value === "number") {
      gl.uniform1f(loc, value);
    } else if (value instanceof Float32Array) {
      if (value.length === 4) gl.uniform4fv(loc, value);
      else if (value.length === 9) gl.uniformMatrix3fv(loc, false, value);
      else if (value.length === 16) gl.uniformMatrix4fv(loc, false, value);
    } else if (value.length === 2) {
      gl.uniform2f(loc, value[0], value[1]);
    } else if (value.length === 3) {
      gl.uniform3f(loc, value[0], value[1], value[2]);
    } else if (value.length === 4) {
      gl.uniform4f(loc, value[0], value[1], value[2], value[3]);
    }
  }
}

/** Set an integer uniform (used for sampler bindings). */
export function setUniformInt(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
  value: number
): void {
  const loc = gl.getUniformLocation(program, name);
  if (loc) gl.uniform1i(loc, value);
}
```

- [ ] **Step 2: Verify it compiles**

Run: `bunx tsc --noEmit`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/core/shader-program.ts
git commit -m "add webgl shader program compilation helpers"
```

---

### Task 3: Fullscreen quad vertex shader + draw helper

**Files:**
- Create: `src/shaders/quad.vert`
- Create: `src/core/fullscreen-quad.ts`

- [ ] **Step 1: Write `src/shaders/quad.vert`**

A fullscreen quad that covers the viewport. Outputs `v_uv` in 0-1 range, bottom-left origin.

```glsl
#version 300 es
precision highp float;

// Two-triangle fullscreen quad using gl_VertexID (no vertex buffer needed)
out vec2 v_uv;

void main() {
  // Vertices: (-1,-1), (3,-1), (-1,3) — a single oversized triangle
  float x = float((gl_VertexID & 1) << 2) - 1.0;
  float y = float((gl_VertexID & 2) << 1) - 1.0;
  v_uv = vec2(x * 0.5 + 0.5, y * 0.5 + 0.5);
  gl_Position = vec4(x, y, 0.0, 1.0);
}
```

- [ ] **Step 2: Write `src/core/fullscreen-quad.ts`**

A helper that creates a VAO and draws the fullscreen triangle.

```ts
export function createFullscreenQuad(gl: WebGL2RenderingContext): WebGLVertexArrayObject {
  const vao = gl.createVertexArray();
  if (!vao) throw new Error("Failed to create VAO");
  // No buffers needed — quad.vert uses gl_VertexID
  return vao;
}

export function drawFullscreenQuad(gl: WebGL2RenderingContext, vao: WebGLVertexArrayObject): void {
  gl.bindVertexArray(vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
}
```

- [ ] **Step 3: Verify it compiles**

Run: `bunx tsc --noEmit`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add src/shaders/quad.vert src/core/fullscreen-quad.ts
git commit -m "add fullscreen quad vertex shader and draw helper"
```

---

### Task 4: Post-processing chain with ping-pong FBOs

**Files:**
- Create: `src/core/post-processing.ts`

- [ ] **Step 1: Write `src/core/post-processing.ts`**

Manages framebuffer objects and executes an ordered chain of post-processing passes.

```ts
import { createProgram, setUniforms, setUniformInt, type UniformValue } from "./shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "./fullscreen-quad";
import quadVert from "../shaders/quad.vert";

export interface PostPass {
  /** Human-readable name for debugging. */
  name: string;
  /**
   * Render this pass. Receives the input texture and writes to the current FBO
   * (already bound by the chain). For simple single-shader passes, use
   * `createSimplePass`. Multi-pass effects (like bloom) implement this directly.
   */
  render(ctx: PostPassContext): void;
  /** Clean up GL resources. */
  destroy(gl: WebGL2RenderingContext): void;
}

export interface PostPassContext {
  gl: WebGL2RenderingContext;
  /** Texture containing the previous pass's output. */
  inputTexture: WebGLTexture;
  /** Canvas resolution in pixels. */
  resolution: [number, number];
  /** Seconds since mount. */
  time: number;
  /** The quad VAO — call drawFullscreenQuad(gl, quad) to render. */
  quad: WebGLVertexArrayObject;
  /**
   * For multi-pass effects: allocate a temporary FBO. The chain manages
   * cleanup. Returns [framebuffer, texture].
   */
  allocateTempFBO(): [WebGLFramebuffer, WebGLTexture];
}

/** Create a simple single-shader post-processing pass. */
export function createSimplePass(
  gl: WebGL2RenderingContext,
  name: string,
  fragSource: string,
  getUniforms?: (time: number) => Record<string, UniformValue>
): PostPass {
  const program = createProgram(gl, quadVert, fragSource);

  return {
    name,
    render(ctx) {
      ctx.gl.useProgram(program);
      ctx.gl.activeTexture(ctx.gl.TEXTURE0);
      ctx.gl.bindTexture(ctx.gl.TEXTURE_2D, ctx.inputTexture);
      setUniformInt(ctx.gl, program, "u_input", 0);
      setUniforms(ctx.gl, program, {
        u_resolution: ctx.resolution,
        u_time: ctx.time,
      });
      if (getUniforms) {
        setUniforms(ctx.gl, program, getUniforms(ctx.time));
      }
      drawFullscreenQuad(ctx.gl, ctx.quad);
    },
    destroy(gl) {
      gl.deleteProgram(program);
    },
  };
}

interface FBO {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
}

function createFBO(gl: WebGL2RenderingContext, width: number, height: number): FBO {
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const framebuffer = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return { framebuffer, texture };
}

function destroyFBO(gl: WebGL2RenderingContext, fbo: FBO): void {
  gl.deleteFramebuffer(fbo.framebuffer);
  gl.deleteTexture(fbo.texture);
}

export class PostProcessingChain {
  private passes: PostPass[] = [];
  private fbos: [FBO, FBO] | null = null;
  private tempFBOs: FBO[] = [];
  private quad: WebGLVertexArrayObject;
  private width = 0;
  private height = 0;

  constructor(
    private gl: WebGL2RenderingContext,
    passes: PostPass[]
  ) {
    this.passes = passes;
    this.quad = createFullscreenQuad(gl);
  }

  /** Resize FBOs to match canvas. Call whenever canvas size changes. */
  resize(width: number, height: number): void {
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;

    // Destroy old
    if (this.fbos) {
      destroyFBO(this.gl, this.fbos[0]);
      destroyFBO(this.gl, this.fbos[1]);
    }
    for (const fbo of this.tempFBOs) destroyFBO(this.gl, fbo);
    this.tempFBOs = [];

    // Create new ping-pong pair
    this.fbos = [
      createFBO(this.gl, width, height),
      createFBO(this.gl, width, height),
    ];
  }

  /**
   * Returns the framebuffer that the main scene should render into.
   * This is the input to the first post-processing pass.
   * Returns null if there are no passes (render directly to screen).
   */
  getSceneFramebuffer(): WebGLFramebuffer | null {
    if (this.passes.length === 0 || !this.fbos) return null;
    return this.fbos[0].framebuffer;
  }

  /**
   * Execute all passes. Call after the main scene has been rendered
   * into the scene framebuffer.
   */
  execute(time: number): void {
    if (this.passes.length === 0 || !this.fbos) return;

    const gl = this.gl;
    let readIndex = 0; // which FBO to read from

    for (let i = 0; i < this.passes.length; i++) {
      const isLast = i === this.passes.length - 1;
      const writeTarget = isLast ? null : this.fbos[1 - readIndex].framebuffer;

      gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget);
      gl.viewport(0, 0, this.width, this.height);

      const ctx: PostPassContext = {
        gl,
        inputTexture: this.fbos[readIndex].texture,
        resolution: [this.width, this.height],
        time,
        quad: this.quad,
        allocateTempFBO: () => {
          const fbo = createFBO(gl, this.width, this.height);
          this.tempFBOs.push(fbo);
          return [fbo.framebuffer, fbo.texture];
        },
      };

      this.passes[i].render(ctx);
      if (!isLast) readIndex = 1 - readIndex;
    }

    // Clean up temp FBOs allocated during this frame
    for (const fbo of this.tempFBOs) destroyFBO(gl, fbo);
    this.tempFBOs = [];
  }

  destroy(): void {
    for (const pass of this.passes) pass.destroy(this.gl);
    if (this.fbos) {
      destroyFBO(this.gl, this.fbos[0]);
      destroyFBO(this.gl, this.fbos[1]);
    }
    for (const fbo of this.tempFBOs) destroyFBO(this.gl, fbo);
    this.gl.deleteVertexArray(this.quad);
  }
}
```

- [ ] **Step 2: Verify it compiles**

Run: `bunx tsc --noEmit`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/core/post-processing.ts
git commit -m "add post-processing chain with ping-pong framebuffers"
```

---

### Task 5: Renderer interface and element discovery

**Files:**
- Create: `src/renderers/types.ts`
- Create: `src/core/element-observer.ts`

- [ ] **Step 1: Write `src/renderers/types.ts`**

```ts
export interface CosmicElement {
  /** The DOM element with .cosmic class. */
  el: HTMLElement;
  /** Bounding rect in CSS pixels, relative to the viewport. */
  rect: DOMRect;
  /** Computed border-radius in px (overlay renderer uses for SDF). */
  borderRadius: number;
}

export interface CosmicRenderer {
  /** Initialize the renderer. Creates canvas, sets up GL state. */
  init(container: HTMLElement, gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): void;
  /**
   * Render one frame. The renderer should:
   * 1. Run the user's shader
   * 2. Mask it to .cosmic elements
   * 3. Output to the provided framebuffer (or screen if null)
   */
  render(
    elements: CosmicElement[],
    time: number,
    mouse: [number, number],
    outputFramebuffer: WebGLFramebuffer | null
  ): void;
  /** Clean up all GL resources. */
  destroy(): void;
}
```

- [ ] **Step 2: Write `src/core/element-observer.ts`**

Discovers `.cosmic` elements and tracks their bounding rects.

```ts
import type { CosmicElement } from "../renderers/types";

export class ElementObserver {
  private elements: Map<HTMLElement, CosmicElement> = new Map();
  private mutationObserver: MutationObserver;
  private resizeObserver: ResizeObserver;
  private container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;

    // Initial scan
    this.scan();

    // Watch for DOM changes
    this.mutationObserver = new MutationObserver(() => this.scan());
    this.mutationObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });

    // Watch for size changes
    this.resizeObserver = new ResizeObserver(() => this.updateRects());
    this.resizeObserver.observe(container);
  }

  private scan(): void {
    const current = new Set(
      this.container.querySelectorAll<HTMLElement>(".cosmic")
    );

    // Remove old
    for (const el of this.elements.keys()) {
      if (!current.has(el)) {
        this.elements.delete(el);
        this.resizeObserver.unobserve(el);
      }
    }

    // Add new
    for (const el of current) {
      if (!this.elements.has(el)) {
        this.resizeObserver.observe(el);
        this.elements.set(el, {
          el,
          rect: el.getBoundingClientRect(),
          borderRadius: parseFloat(getComputedStyle(el).borderRadius) || 0,
        });
      }
    }
  }

  /** Refresh all bounding rects. Call before each frame. */
  updateRects(): void {
    for (const [el, cosmic] of this.elements) {
      cosmic.rect = el.getBoundingClientRect();
      cosmic.borderRadius = parseFloat(getComputedStyle(el).borderRadius) || 0;
    }
  }

  getElements(): CosmicElement[] {
    return Array.from(this.elements.values());
  }

  destroy(): void {
    this.mutationObserver.disconnect();
    this.resizeObserver.disconnect();
    this.elements.clear();
  }
}
```

- [ ] **Step 3: Verify it compiles**

Run: `bunx tsc --noEmit`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add src/renderers/types.ts src/core/element-observer.ts
git commit -m "add renderer interface and element observer"
```

---

### Task 6: Overlay renderer

**Files:**
- Create: `src/shaders/overlay-mask.frag`
- Create: `src/renderers/overlay.ts`

- [ ] **Step 1: Write `src/shaders/overlay-mask.frag`**

Fragment shader that runs the user's shader and masks it to element rects with SDF border-radius support.

```glsl
#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;

// Element rects: vec4(x, y, width, height) in pixels, top-left origin
// Border radii: float per element
#define MAX_ELEMENTS 64
uniform vec4 u_rects[MAX_ELEMENTS];
uniform float u_radii[MAX_ELEMENTS];
uniform int u_elementCount;

// --- USER SHADER INSERTED HERE ---
// The pipeline replaces this marker with the user's shader body.
// It must define: vec4 cosmicShader(vec2 uv, vec2 resolution, float time, vec2 mouse)
// __COSMIC_SHADER_PLACEHOLDER__

float sdRoundBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - halfSize + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

void main() {
  vec2 pixel = v_uv * u_resolution;
  // Flip Y: v_uv is bottom-left origin, CSS rects are top-left
  pixel.y = u_resolution.y - pixel.y;

  float mask = 0.0;
  for (int i = 0; i < MAX_ELEMENTS; i++) {
    if (i >= u_elementCount) break;
    vec4 rect = u_rects[i];
    float radius = u_radii[i];
    vec2 center = rect.xy + rect.zw * 0.5;
    vec2 halfSize = rect.zw * 0.5;
    float d = sdRoundBox(pixel - center, halfSize, radius);
    // Antialiased edge
    mask = max(mask, 1.0 - smoothstep(-1.0, 1.0, d));
  }

  if (mask < 0.001) discard;

  vec4 shaderColor = cosmicShader(v_uv, u_resolution, u_time, u_mouse);
  fragColor = vec4(shaderColor.rgb, shaderColor.a * mask);
}
```

- [ ] **Step 2: Write `src/renderers/overlay.ts`**

```ts
import type { CosmicElement, CosmicRenderer } from "./types";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import overlayMaskFrag from "../shaders/overlay-mask.frag";

const MAX_ELEMENTS = 64;

/**
 * Wraps a user shader body into the function signature expected by the mask shader.
 * The user writes a main() that sets gl_FragColor; we transform it into
 * a function `cosmicShader(uv, resolution, time, mouse)` that returns vec4.
 */
function wrapUserShader(shaderBody: string): string {
  // Replace the placeholder in the mask shader with a function wrapping the user's code.
  // The user's shader uses globals: uv, u_resolution, u_time, u_mouse, gl_FragColor.
  // We remap these into the function scope.
  const wrapper = `
vec4 cosmicShader(vec2 uv, vec2 cs_resolution, float cs_time, vec2 cs_mouse) {
  vec2 u_resolution = cs_resolution;
  float u_time = cs_time;
  vec2 u_mouse = cs_mouse;
  vec4 gl_FragColor;
  {
    ${shaderBody}
  }
  return gl_FragColor;
}
`;
  return overlayMaskFrag.replace(
    "// __COSMIC_SHADER_PLACEHOLDER__",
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

    // Inject CSS so .cosmic elements are transparent
    this.styleEl = document.createElement("style");
    this.styleEl.textContent = ".cosmic { background: transparent !important; }";
    document.head.appendChild(this.styleEl);

    // Canvas sits behind everything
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
    outputFramebuffer: WebGLFramebuffer | null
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

    // Upload element rects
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
```

- [ ] **Step 3: Verify it compiles**

Run: `bunx tsc --noEmit`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add src/shaders/overlay-mask.frag src/renderers/overlay.ts
git commit -m "add overlay renderer with SDF rect masking"
```

---

### Task 7: Canvas API renderer

**Files:**
- Create: `src/shaders/canvas-api-composite.frag`
- Create: `src/renderers/canvas-api.ts`

- [ ] **Step 1: Write `src/shaders/canvas-api-composite.frag`**

Composites the user's shader masked by element textures uploaded via `texElementImage2D`.

```glsl
#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;

// Element textures (uploaded via texElementImage2D)
#define MAX_ELEMENTS 16
uniform sampler2D u_elements[MAX_ELEMENTS];
uniform int u_elementCount;

// __COSMIC_SHADER_PLACEHOLDER__

void main() {
  vec4 shaderColor = cosmicShader(v_uv, u_resolution, u_time, u_mouse);

  // Composite: accumulate alpha from all element textures
  float mask = 0.0;
  for (int i = 0; i < MAX_ELEMENTS; i++) {
    if (i >= u_elementCount) break;
    vec4 elTex = texture(u_elements[i], v_uv);
    mask = max(mask, elTex.a);
  }

  fragColor = vec4(shaderColor.rgb * mask, mask);
}
```

- [ ] **Step 2: Write `src/renderers/canvas-api.ts`**

```ts
import type { CosmicElement, CosmicRenderer } from "./types";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import compositeFrag from "../shaders/canvas-api-composite.frag";

const MAX_ELEMENTS = 16;

/**
 * Wraps user shader body into the cosmicShader function for the composite shader.
 * Same approach as overlay renderer.
 */
function wrapUserShader(shaderBody: string): string {
  const wrapper = `
vec4 cosmicShader(vec2 uv, vec2 cs_resolution, float cs_time, vec2 cs_mouse) {
  vec2 u_resolution = cs_resolution;
  float u_time = cs_time;
  vec2 u_mouse = cs_mouse;
  vec4 gl_FragColor;
  {
    ${shaderBody}
  }
  return gl_FragColor;
}
`;
  return compositeFrag.replace(
    "// __COSMIC_SHADER_PLACEHOLDER__",
    wrapper
  );
}

/**
 * Canvas API Renderer — uses the HTML-in-Canvas API (Chrome Canary).
 *
 * Requires chrome://flags/#canvas-draw-element to be enabled.
 * All DOM content must be children of the <canvas layoutsubtree> element.
 */
export class CanvasAPIRenderer implements CosmicRenderer {
  private gl!: WebGL2RenderingContext;
  private canvas!: HTMLCanvasElement;
  private program!: WebGLProgram;
  private quad!: WebGLVertexArrayObject;
  private elementTextures: WebGLTexture[] = [];

  constructor(private shaderSource: string) {}

  init(container: HTMLElement, gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): void {
    this.gl = gl;
    this.canvas = canvas;

    const fragSource = wrapUserShader(this.shaderSource);
    this.program = createProgram(gl, quadVert, fragSource);
    this.quad = createFullscreenQuad(gl);

    // Set layoutsubtree attribute — this is the key API surface
    canvas.setAttribute("layoutsubtree", "");

    // Move container's children into the canvas
    while (container.firstChild) {
      if (container.firstChild !== canvas) {
        canvas.appendChild(container.firstChild);
      } else {
        break;
      }
    }
    container.prepend(canvas);

    // Canvas must cover the full page
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";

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
  }

  render(
    elements: CosmicElement[],
    time: number,
    mouse: [number, number],
    outputFramebuffer: WebGLFramebuffer | null
  ): void {
    const gl = this.gl;
    const count = Math.min(elements.length, MAX_ELEMENTS);

    // Upload each .cosmic element as a texture
    for (let i = 0; i < count; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.elementTextures[i]);
      // texElementImage2D is the new API — uploads element's rendered pixels
      // TypeScript doesn't know about this yet, so we cast
      (gl as any).texElementImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        elements[i].el
      );
    }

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

    // Bind element texture samplers
    for (let i = 0; i < count; i++) {
      setUniformInt(gl, this.program, `u_elements[${i}]`, i);
    }

    const countLoc = gl.getUniformLocation(this.program, "u_elementCount");
    if (countLoc) gl.uniform1i(countLoc, count);

    drawFullscreenQuad(gl, this.quad);
  }

  destroy(): void {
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
```

- [ ] **Step 3: Verify it compiles**

Run: `bunx tsc --noEmit`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add src/shaders/canvas-api-composite.frag src/renderers/canvas-api.ts
git commit -m "add canvas api renderer with texElementImage2D"
```

---

### Task 8: CosmicPipeline — main entry point

**Files:**
- Create: `src/core/pipeline.ts`
- Modify: `src/index.ts`

- [ ] **Step 1: Write `src/core/pipeline.ts`**

Orchestrates the renderer, post-processing chain, render loop, mouse tracking, and element observation.

```ts
import { ElementObserver } from "./element-observer";
import { PostProcessingChain, type PostPass } from "./post-processing";
import { OverlayRenderer } from "../renderers/overlay";
import { CanvasAPIRenderer, isCanvasAPIAvailable } from "../renderers/canvas-api";
import type { CosmicRenderer } from "../renderers/types";

export interface CosmicPipelineOptions {
  /** GLSL fragment shader body. Must write to gl_FragColor. Uses uv, u_resolution, u_time, u_mouse. */
  shader: string;
  /** Ordered post-processing passes. */
  post?: PostPass[];
  /** Renderer backend. 'auto' tries Canvas API first. Default: 'auto'. */
  renderer?: "canvas-api" | "overlay" | "auto";
}

export class CosmicPipeline {
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private renderer: CosmicRenderer | null = null;
  private postChain: PostProcessingChain | null = null;
  private elementObserver: ElementObserver | null = null;
  private animationId: number = 0;
  private startTime: number = 0;
  private mouse: [number, number] = [0, 0];
  private container: HTMLElement | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(private options: CosmicPipelineOptions) {}

  mount(container: HTMLElement): void {
    this.container = container;

    // Create canvas + WebGL2 context
    this.canvas = document.createElement("canvas");
    this.gl = this.canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
    });
    if (!this.gl) throw new Error("WebGL2 not supported");

    // Enable float textures for HDR post-processing
    this.gl.getExtension("EXT_color_buffer_float");

    // Choose renderer
    const rendererType = this.options.renderer ?? "auto";
    if (rendererType === "canvas-api" || (rendererType === "auto" && isCanvasAPIAvailable())) {
      this.renderer = new CanvasAPIRenderer(this.options.shader);
    } else {
      this.renderer = new OverlayRenderer(this.options.shader);
    }

    this.renderer.init(container, this.gl, this.canvas);

    // Post-processing
    this.postChain = new PostProcessingChain(this.gl, this.options.post ?? []);

    // Element observer
    this.elementObserver = new ElementObserver(container);

    // Size the canvas
    this.handleResize();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Mouse tracking
    window.addEventListener("mousemove", this.onMouseMove);

    // Start render loop
    this.startTime = performance.now() / 1000;
    this.tick();
  }

  private handleResize = (): void => {
    if (!this.canvas || !this.gl || !this.postChain) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round(this.canvas.clientWidth * dpr);
    const height = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.postChain.resize(width, height);
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    const dpr = window.devicePixelRatio || 1;
    this.mouse = [e.clientX * dpr, e.clientY * dpr];
  };

  private tick = (): void => {
    if (!this.gl || !this.renderer || !this.postChain || !this.elementObserver) return;

    const time = performance.now() / 1000 - this.startTime;

    // Update element positions
    this.elementObserver.updateRects();
    const elements = this.elementObserver.getElements();

    // Render scene to post-processing input (or screen if no passes)
    const sceneFBO = this.postChain.getSceneFramebuffer();
    this.renderer.render(elements, time, this.mouse, sceneFBO);

    // Run post-processing
    this.postChain.execute(time);

    this.animationId = requestAnimationFrame(this.tick);
  };

  /** Get the active renderer type. */
  getRendererType(): "canvas-api" | "overlay" {
    return this.renderer instanceof CanvasAPIRenderer ? "canvas-api" : "overlay";
  }

  destroy(): void {
    cancelAnimationFrame(this.animationId);
    window.removeEventListener("mousemove", this.onMouseMove);
    this.resizeObserver?.disconnect();
    this.elementObserver?.destroy();
    this.postChain?.destroy();
    this.renderer?.destroy();
    this.canvas?.remove();
    this.gl = null;
    this.canvas = null;
    this.renderer = null;
    this.postChain = null;
    this.elementObserver = null;
    this.container = null;
  }
}
```

- [ ] **Step 2: Update `src/index.ts` with public exports**

```ts
export { CosmicPipeline, type CosmicPipelineOptions } from "./core/pipeline";
export { PostProcessingChain, createSimplePass, type PostPass, type PostPassContext } from "./core/post-processing";
export { isCanvasAPIAvailable } from "./renderers/canvas-api";
export type { CosmicElement, CosmicRenderer } from "./renderers/types";
```

- [ ] **Step 3: Verify it compiles**

Run: `bunx tsc --noEmit`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add src/core/pipeline.ts src/index.ts
git commit -m "add cosmic pipeline — main entry point with render loop"
```

---

### Task 9: Starter shaders

**Files:**
- Create: `src/shaders/iridescence.frag`
- Create: `src/shaders/plasma.frag`
- Create: `src/shaders/noise.frag`

- [ ] **Step 1: Write `src/shaders/iridescence.frag`**

Thin-film interference iridescence — shifts hue based on view angle approximation and position.

```glsl
// Iridescence — thin-film interference simulation
// Maps position to a spectral color via cosine palette + angular variation

void main() {
  vec2 p = uv * 2.0 - 1.0;
  float angle = atan(p.y, p.x);
  float dist = length(p);

  // Simulate view-angle-dependent thin-film interference
  float film = sin(dist * 8.0 - u_time * 0.5 + angle * 3.0) * 0.5 + 0.5;
  float iridAngle = film * 6.2831 + u_time * 0.3;

  // Spectral cosine palette
  vec3 a = vec3(0.5, 0.5, 0.5);
  vec3 b = vec3(0.5, 0.5, 0.5);
  vec3 c = vec3(1.0, 1.0, 1.0);
  vec3 d = vec3(0.00, 0.33, 0.67);

  vec3 color = a + b * cos(6.2831 * (c * film + d) + iridAngle);

  // Add some shimmer
  float shimmer = sin(p.x * 20.0 + u_time) * sin(p.y * 20.0 - u_time * 0.7) * 0.1;
  color += shimmer;

  gl_FragColor = vec4(color, 1.0);
}
```

- [ ] **Step 2: Write `src/shaders/plasma.frag`**

```glsl
// Classic plasma — sum of sines at different frequencies and phases

void main() {
  vec2 p = uv * 8.0;
  float t = u_time * 0.5;

  float v1 = sin(p.x + t);
  float v2 = sin(p.y + t * 0.7);
  float v3 = sin(p.x + p.y + t * 0.5);
  float v4 = sin(sqrt(p.x * p.x + p.y * p.y) + t);

  float v = (v1 + v2 + v3 + v4) * 0.25;

  vec3 color = vec3(
    sin(v * 3.14159) * 0.5 + 0.5,
    sin(v * 3.14159 + 2.094) * 0.5 + 0.5,
    sin(v * 3.14159 + 4.188) * 0.5 + 0.5
  );

  gl_FragColor = vec4(color, 1.0);
}
```

- [ ] **Step 3: Write `src/shaders/noise.frag`**

Simplex-style noise at multiple octaves with slow drift.

```glsl
// Noise field — FBM noise with slow drift

// Simple hash-based noise (no external deps)
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                      -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float fbm(vec2 p) {
  float f = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    f += amp * snoise(p);
    p *= 2.0;
    amp *= 0.5;
  }
  return f;
}

void main() {
  vec2 p = uv * 3.0;
  float t = u_time * 0.15;

  float n = fbm(p + vec2(t, t * 0.7));

  // Map noise to warm/cool palette
  vec3 warm = vec3(1.0, 0.4, 0.2);
  vec3 cool = vec3(0.2, 0.3, 0.8);
  vec3 color = mix(cool, warm, n * 0.5 + 0.5);

  gl_FragColor = vec4(color, 1.0);
}
```

- [ ] **Step 4: Verify build**

Run: `bunx vite build`
Expected: Build succeeds. GLSL files are imported as strings.

- [ ] **Step 5: Commit**

```bash
git add src/shaders/iridescence.frag src/shaders/plasma.frag src/shaders/noise.frag
git commit -m "add starter shaders: iridescence, plasma, noise field"
```

---

### Task 10: Post-processing passes — bloom, interlace, chromatic aberration

**Files:**
- Create: `src/shaders/bloom-extract.frag`
- Create: `src/shaders/blur.frag`
- Create: `src/shaders/bloom-combine.frag`
- Create: `src/shaders/interlace.frag`
- Create: `src/shaders/chromatic.frag`
- Create: `src/passes/bloom.ts`
- Create: `src/passes/interlace.ts`
- Create: `src/passes/chromatic-aberration.ts`
- Create: `src/passes/custom.ts`
- Modify: `src/index.ts`

- [ ] **Step 1: Write `src/shaders/bloom-extract.frag`**

Extracts bright pixels above a threshold.

```glsl
#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform float u_threshold;

void main() {
  vec4 color = texture(u_input, v_uv);
  float brightness = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  fragColor = brightness > u_threshold ? color : vec4(0.0);
}
```

- [ ] **Step 2: Write `src/shaders/blur.frag`**

Directional Gaussian blur — direction set via uniform.

```glsl
#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform vec2 u_resolution;
uniform vec2 u_direction; // (1,0) for horizontal, (0,1) for vertical
uniform float u_radius;

void main() {
  vec2 texelSize = 1.0 / u_resolution;
  vec4 result = vec4(0.0);
  float totalWeight = 0.0;

  int samples = int(u_radius);
  for (int i = -samples; i <= samples; i++) {
    float fi = float(i);
    float weight = exp(-0.5 * (fi * fi) / (u_radius * u_radius * 0.25));
    vec2 offset = u_direction * texelSize * fi;
    result += texture(u_input, v_uv + offset) * weight;
    totalWeight += weight;
  }

  fragColor = result / totalWeight;
}
```

- [ ] **Step 3: Write `src/shaders/bloom-combine.frag`**

Additively blends bloom with the original.

```glsl
#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;    // original scene
uniform sampler2D u_bloom;    // blurred bright pixels
uniform float u_intensity;

void main() {
  vec4 original = texture(u_input, v_uv);
  vec4 bloom = texture(u_bloom, v_uv);
  fragColor = original + bloom * u_intensity;
}
```

- [ ] **Step 4: Write `src/shaders/interlace.frag`**

Scanline effect.

```glsl
#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_lineWidth;
uniform float u_opacity;

void main() {
  vec4 color = texture(u_input, v_uv);
  float line = mod(gl_FragCoord.y, u_lineWidth * 2.0);
  float scanline = step(u_lineWidth, line);
  float darken = mix(1.0, 1.0 - u_opacity, scanline);
  fragColor = vec4(color.rgb * darken, color.a);
}
```

- [ ] **Step 5: Write `src/shaders/chromatic.frag`**

RGB channel split.

```glsl
#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform vec2 u_resolution;
uniform float u_offset;

void main() {
  vec2 dir = (v_uv - 0.5) * u_offset / u_resolution;
  float r = texture(u_input, v_uv + dir).r;
  float g = texture(u_input, v_uv).g;
  float b = texture(u_input, v_uv - dir).b;
  float a = texture(u_input, v_uv).a;
  fragColor = vec4(r, g, b, a);
}
```

- [ ] **Step 6: Write `src/passes/bloom.ts`**

Bloom is a multi-pass effect: extract → blur H → blur V → combine.

```ts
import type { PostPass, PostPassContext } from "../core/post-processing";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import extractFrag from "../shaders/bloom-extract.frag";
import blurFrag from "../shaders/blur.frag";
import combineFrag from "../shaders/bloom-combine.frag";

export interface BloomOptions {
  threshold?: number;
  intensity?: number;
  radius?: number;
}

export function bloom(options?: BloomOptions): PostPass {
  const threshold = options?.threshold ?? 0.7;
  const intensity = options?.intensity ?? 1.0;
  const radius = options?.radius ?? 8.0;

  let extractProgram: WebGLProgram;
  let blurProgram: WebGLProgram;
  let combineProgram: WebGLProgram;
  let initialized = false;

  function ensureInit(gl: WebGL2RenderingContext) {
    if (initialized) return;
    extractProgram = createProgram(gl, quadVert, extractFrag);
    blurProgram = createProgram(gl, quadVert, blurFrag);
    combineProgram = createProgram(gl, quadVert, combineFrag);
    initialized = true;
  }

  return {
    name: "bloom",

    render(ctx: PostPassContext) {
      const { gl, inputTexture, resolution, quad } = ctx;
      ensureInit(gl);

      // Allocate temp FBOs for bloom work
      const [extractFBO, extractTex] = ctx.allocateTempFBO();
      const [blurFBO, blurTex] = ctx.allocateTempFBO();

      // Pass 1: Extract bright pixels
      gl.bindFramebuffer(gl.FRAMEBUFFER, extractFBO);
      gl.viewport(0, 0, resolution[0], resolution[1]);
      gl.useProgram(extractProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, extractProgram, "u_input", 0);
      setUniforms(gl, extractProgram, { u_threshold: threshold });
      drawFullscreenQuad(gl, quad);

      // Pass 2: Horizontal blur
      gl.bindFramebuffer(gl.FRAMEBUFFER, blurFBO);
      gl.useProgram(blurProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, extractTex);
      setUniformInt(gl, blurProgram, "u_input", 0);
      setUniforms(gl, blurProgram, {
        u_resolution: resolution,
        u_direction: [1.0, 0.0] as [number, number],
        u_radius: radius,
      });
      drawFullscreenQuad(gl, quad);

      // Pass 3: Vertical blur (write back to extractFBO)
      gl.bindFramebuffer(gl.FRAMEBUFFER, extractFBO);
      gl.useProgram(blurProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blurTex);
      setUniforms(gl, blurProgram, {
        u_direction: [0.0, 1.0] as [number, number],
      });
      drawFullscreenQuad(gl, quad);

      // Pass 4: Combine — write to whatever FBO the chain has bound for us
      // The chain already bound the output FBO before calling render(),
      // but we overwrote it. We need the chain's output, which is the
      // framebuffer that was bound when render() was called.
      // Solution: the chain binds the output AFTER render(). We write to
      // the chain's current target by restoring the binding.
      // Actually, the chain binds output before calling render(). We need
      // to re-bind it. Let's use null (screen) and let the chain handle it.
      // The chain always binds the correct output before calling render(),
      // so we just need to re-bind it here.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); // chain will have set this
      gl.useProgram(combineProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, combineProgram, "u_input", 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, extractTex); // blurred bloom
      setUniformInt(gl, combineProgram, "u_bloom", 1);
      setUniforms(gl, combineProgram, { u_intensity: intensity });
      drawFullscreenQuad(gl, quad);
    },

    destroy(gl) {
      if (initialized) {
        gl.deleteProgram(extractProgram);
        gl.deleteProgram(blurProgram);
        gl.deleteProgram(combineProgram);
      }
    },
  };
}
```

**Important note:** The bloom pass's combine step needs to write to the chain's output FBO, but we've rebound it during intermediate steps. We need to update the `PostPassContext` to track the output FBO. Let's add an `outputFramebuffer` field.

- [ ] **Step 7: Update `src/core/post-processing.ts` — add `outputFramebuffer` to `PostPassContext`**

Add this field to the `PostPassContext` interface:

```ts
export interface PostPassContext {
  gl: WebGL2RenderingContext;
  inputTexture: WebGLTexture;
  resolution: [number, number];
  time: number;
  quad: WebGLVertexArrayObject;
  /** The framebuffer this pass should write its final output to. */
  outputFramebuffer: WebGLFramebuffer | null;
  allocateTempFBO(): [WebGLFramebuffer, WebGLTexture];
}
```

And in the `execute()` method, set it when constructing `ctx`:

```ts
      const ctx: PostPassContext = {
        gl,
        inputTexture: this.fbos[readIndex].texture,
        resolution: [this.width, this.height],
        time,
        quad: this.quad,
        outputFramebuffer: writeTarget,
        allocateTempFBO: () => {
          const fbo = createFBO(gl, this.width, this.height);
          this.tempFBOs.push(fbo);
          return [fbo.framebuffer, fbo.texture];
        },
      };
```

Then update bloom's combine step to use `ctx.outputFramebuffer`:

Replace `gl.bindFramebuffer(gl.FRAMEBUFFER, null);` with `gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.outputFramebuffer);` in the bloom pass's final combine step.

- [ ] **Step 8: Write `src/passes/interlace.ts`**

```ts
import { createSimplePass, type PostPass } from "../core/post-processing";
import interlaceFrag from "../shaders/interlace.frag";

export interface InterlaceOptions {
  lineWidth?: number;
  opacity?: number;
}

let gl_ref: WebGL2RenderingContext | null = null;

export function interlace(options?: InterlaceOptions): PostPass {
  const lineWidth = options?.lineWidth ?? 2.0;
  const opacity = options?.opacity ?? 0.15;

  // Defer program creation until first render (need GL context)
  let pass: PostPass | null = null;

  return {
    name: "interlace",
    render(ctx) {
      if (!pass) {
        pass = createSimplePass(ctx.gl, "interlace", interlaceFrag, () => ({
          u_lineWidth: lineWidth,
          u_opacity: opacity,
        }));
      }
      pass.render(ctx);
    },
    destroy(gl) {
      pass?.destroy(gl);
    },
  };
}
```

- [ ] **Step 9: Write `src/passes/chromatic-aberration.ts`**

```ts
import { createSimplePass, type PostPass } from "../core/post-processing";
import chromaticFrag from "../shaders/chromatic.frag";

export interface ChromaticAberrationOptions {
  offset?: number;
}

export function chromaticAberration(options?: ChromaticAberrationOptions): PostPass {
  const offset = options?.offset ?? 3.0;

  let pass: PostPass | null = null;

  return {
    name: "chromaticAberration",
    render(ctx) {
      if (!pass) {
        pass = createSimplePass(ctx.gl, "chromaticAberration", chromaticFrag, () => ({
          u_offset: offset,
        }));
      }
      pass.render(ctx);
    },
    destroy(gl) {
      pass?.destroy(gl);
    },
  };
}
```

- [ ] **Step 10: Write `src/passes/custom.ts`**

```ts
import { createSimplePass, type PostPass } from "../core/post-processing";
import type { UniformValue } from "../core/shader-program";

export function customPass(
  fragmentShader: string,
  uniforms?: Record<string, UniformValue>
): PostPass {
  let pass: PostPass | null = null;

  return {
    name: "custom",
    render(ctx) {
      if (!pass) {
        pass = createSimplePass(ctx.gl, "custom", fragmentShader, uniforms ? () => uniforms : undefined);
      }
      pass.render(ctx);
    },
    destroy(gl) {
      pass?.destroy(gl);
    },
  };
}
```

- [ ] **Step 11: Update `src/index.ts` — add pass exports**

Add these exports to the existing `src/index.ts`:

```ts
export { bloom, type BloomOptions } from "./passes/bloom";
export { interlace, type InterlaceOptions } from "./passes/interlace";
export { chromaticAberration, type ChromaticAberrationOptions } from "./passes/chromatic-aberration";
export { customPass } from "./passes/custom";
```

- [ ] **Step 12: Verify it compiles**

Run: `bunx tsc --noEmit`
Expected: No errors.

- [ ] **Step 13: Commit**

```bash
git add src/shaders/bloom-extract.frag src/shaders/blur.frag src/shaders/bloom-combine.frag \
  src/shaders/interlace.frag src/shaders/chromatic.frag \
  src/passes/bloom.ts src/passes/interlace.ts src/passes/chromatic-aberration.ts src/passes/custom.ts \
  src/core/post-processing.ts src/index.ts
git commit -m "add post-processing passes: bloom, interlace, chromatic aberration, custom"
```

---

### Task 11: Demo page

**Files:**
- Create: `demo/index.html`
- Create: `demo/demo.ts`
- Modify: `vite.config.ts`

- [ ] **Step 1: Update `vite.config.ts` to serve demo as the dev entry**

```ts
import { defineConfig } from "vite";
import glsl from "vite-plugin-glsl";

export default defineConfig({
  plugins: [glsl()],
  root: "demo",
  build: {
    lib: {
      entry: "../src/index.ts",
      formats: ["es"],
      fileName: "cosmic-modern",
    },
    outDir: "../dist",
  },
});
```

- [ ] **Step 2: Write `demo/index.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>cosmic-modern</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }

    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #0a0a0a;
      color: #e0e0e0;
      min-height: 100vh;
      overflow-x: hidden;
    }

    .layout {
      max-width: 960px;
      margin: 0 auto;
      padding: 4rem 2rem;
      display: flex;
      flex-direction: column;
      gap: 3rem;
    }

    h1.cosmic {
      font-size: 4rem;
      font-weight: 800;
      letter-spacing: -0.03em;
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }

    .subtitle {
      font-size: 1.2rem;
      color: #666;
      max-width: 500px;
    }

    .card-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      gap: 1.5rem;
    }

    .card.cosmic {
      border-radius: 16px;
      padding: 2rem;
      min-height: 180px;
      display: flex;
      align-items: flex-end;
      border: 1px solid rgba(255,255,255,0.1);
    }

    .card span {
      font-size: 0.85rem;
      font-weight: 600;
      color: #fff;
      mix-blend-mode: difference;
    }

    .shapes {
      display: flex;
      gap: 2rem;
      align-items: center;
      flex-wrap: wrap;
    }

    .circle.cosmic {
      width: 100px;
      height: 100px;
      border-radius: 50%;
    }

    .circle.large.cosmic {
      width: 200px;
      height: 200px;
    }

    .pill.cosmic {
      border-radius: 999px;
      padding: 0.75rem 2rem;
      font-weight: 600;
      font-size: 0.9rem;
      color: #fff;
      mix-blend-mode: difference;
    }

    svg.cosmic-svg {
      overflow: visible;
    }

    /* Controls panel */
    .controls {
      position: fixed;
      top: 1rem;
      right: 1rem;
      background: rgba(20, 20, 20, 0.9);
      backdrop-filter: blur(10px);
      border: 1px solid #333;
      border-radius: 12px;
      padding: 1rem;
      font-size: 0.8rem;
      z-index: 1000;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      min-width: 200px;
    }

    .controls label {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
    }

    .controls select, .controls input {
      background: #222;
      border: 1px solid #444;
      border-radius: 4px;
      color: #fff;
      padding: 0.25rem 0.5rem;
      font-size: 0.75rem;
    }

    .renderer-badge {
      font-size: 0.65rem;
      padding: 0.2rem 0.5rem;
      border-radius: 4px;
      background: #1a1a2e;
      border: 1px solid #333;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
  </style>
</head>
<body>
  <div class="controls">
    <div>
      <strong>cosmic-modern</strong>
      <span class="renderer-badge" id="rendererBadge">—</span>
    </div>
    <label>
      Shader
      <select id="shaderSelect">
        <option value="iridescence">Iridescence</option>
        <option value="plasma">Plasma</option>
        <option value="noise">Noise Field</option>
      </select>
    </label>
    <label>
      Renderer
      <select id="rendererSelect">
        <option value="auto">Auto</option>
        <option value="overlay">Overlay</option>
        <option value="canvas-api">Canvas API</option>
      </select>
    </label>
    <label>
      Bloom
      <input type="checkbox" id="bloomToggle" checked>
    </label>
    <label>
      Interlace
      <input type="checkbox" id="interlaceToggle">
    </label>
    <label>
      Chromatic
      <input type="checkbox" id="chromaticToggle">
    </label>
  </div>

  <div class="layout" id="content">
    <div>
      <h1 class="cosmic">cosmic modern</h1>
      <p class="subtitle">shader as fill. any element. one class.</p>
    </div>

    <div class="card-grid">
      <div class="card cosmic"><span>card one</span></div>
      <div class="card cosmic"><span>card two</span></div>
      <div class="card cosmic"><span>card three</span></div>
      <div class="card cosmic"><span>card four</span></div>
    </div>

    <div class="shapes">
      <div class="circle cosmic"></div>
      <div class="circle large cosmic"></div>
      <div class="circle cosmic"></div>
      <div class="pill cosmic">iridescent pill</div>
      <div class="pill cosmic">another one</div>
    </div>

    <svg width="300" height="200" class="cosmic-svg">
      <circle cx="100" cy="100" r="80" class="cosmic" fill="transparent"/>
      <rect x="170" y="20" width="120" height="160" rx="20" class="cosmic" fill="transparent"/>
    </svg>
  </div>

  <script type="module" src="./demo.ts"></script>
</body>
</html>
```

- [ ] **Step 3: Write `demo/demo.ts`**

```ts
import { CosmicPipeline, bloom, interlace, chromaticAberration, type PostPass } from "../src/index";
import iridescenceSrc from "../src/shaders/iridescence.frag";
import plasmaSrc from "../src/shaders/plasma.frag";
import noiseSrc from "../src/shaders/noise.frag";

const shaders: Record<string, string> = {
  iridescence: iridescenceSrc,
  plasma: plasmaSrc,
  noise: noiseSrc,
};

// State
let currentShader = "iridescence";
let currentRenderer: "auto" | "overlay" | "canvas-api" = "auto";
let bloomEnabled = true;
let interlaceEnabled = false;
let chromaticEnabled = false;
let pipeline: CosmicPipeline | null = null;

function buildPasses(): PostPass[] {
  const passes: PostPass[] = [];
  if (bloomEnabled) passes.push(bloom({ threshold: 0.5, intensity: 0.8, radius: 10 }));
  if (interlaceEnabled) passes.push(interlace({ lineWidth: 2, opacity: 0.2 }));
  if (chromaticEnabled) passes.push(chromaticAberration({ offset: 4.0 }));
  return passes;
}

function rebuildPipeline(): void {
  pipeline?.destroy();

  pipeline = new CosmicPipeline({
    shader: shaders[currentShader],
    post: buildPasses(),
    renderer: currentRenderer,
  });

  pipeline.mount(document.getElementById("content")!);

  // Update badge
  const badge = document.getElementById("rendererBadge")!;
  badge.textContent = pipeline.getRendererType();
}

// Wire up controls
document.getElementById("shaderSelect")!.addEventListener("change", (e) => {
  currentShader = (e.target as HTMLSelectElement).value;
  rebuildPipeline();
});

document.getElementById("rendererSelect")!.addEventListener("change", (e) => {
  currentRenderer = (e.target as HTMLSelectElement).value as typeof currentRenderer;
  rebuildPipeline();
});

document.getElementById("bloomToggle")!.addEventListener("change", (e) => {
  bloomEnabled = (e.target as HTMLInputElement).checked;
  rebuildPipeline();
});

document.getElementById("interlaceToggle")!.addEventListener("change", (e) => {
  interlaceEnabled = (e.target as HTMLInputElement).checked;
  rebuildPipeline();
});

document.getElementById("chromaticToggle")!.addEventListener("change", (e) => {
  chromaticEnabled = (e.target as HTMLInputElement).checked;
  rebuildPipeline();
});

// Initial launch
rebuildPipeline();
```

- [ ] **Step 4: Verify dev server works**

Run: `bunx vite`
Expected: Dev server starts. Open `http://localhost:5173` — you should see the demo page with `.cosmic` elements filled by the iridescence shader.

- [ ] **Step 5: Commit**

```bash
git add demo/index.html demo/demo.ts vite.config.ts
git commit -m "add demo page with shader/renderer/post-processing controls"
```

---

### Task 12: Approaches log for blog post

**Files:**
- Create: `docs/approaches.md`

- [ ] **Step 1: Write `docs/approaches.md`**

```markdown
# Cosmic Modern — Approaches Log

Notes for a future blog post comparing two ways to use WebGL shaders as fill for DOM elements.

## The Problem

In Figma, masking a group over a shader is trivial. On the web, there's no CSS property for "fill this element with a global shader." We built two approaches and compared them.

## Approach 1: HTML-in-Canvas API (Chrome Canary)

**How:** `<canvas layoutsubtree>` wraps all DOM. `texElementImage2D()` uploads each element's rendered pixels as a WebGL texture. The fragment shader runs the generative art and uses element alpha as a mask.

**What worked:**
- (fill in during development)

**What didn't:**
- (fill in during development)

**Performance notes:**
- (fill in during development)

## Approach 2: Overlay (All Browsers)

**How:** Full-screen canvas behind DOM. `ResizeObserver` tracks `.cosmic` element bounding rects. Shader runs globally, masks to rects using SDF with border-radius support.

**What worked:**
- (fill in during development)

**What didn't:**
- (fill in during development)

**Performance notes:**
- (fill in during development)

## Key Differences

| Aspect | Canvas API | Overlay |
|--------|-----------|---------|
| Browser support | Chrome Canary (flag) | All |
| Mask fidelity | Pixel-perfect | Rect + border-radius |
| SVG masking | Yes | No |
| Text masking | Yes | No |
| Scroll sync | Native | 1-frame lag |
| DOM structure | Must be canvas children | Anywhere |
| Post-processing | Same pipeline | Same pipeline |

## Verdict

(fill in after testing both)
```

- [ ] **Step 2: Commit**

```bash
git add docs/approaches.md
git commit -m "add approaches log for blog post"
```

---

### Task 13: End-to-end smoke test

This is a manual verification task to ensure everything works together.

- [ ] **Step 1: Start dev server**

Run: `bunx vite`
Expected: Server starts on `http://localhost:5173`.

- [ ] **Step 2: Verify overlay renderer**

Open the page in any browser (Chrome stable, Firefox, Safari).
Expected:
- `.cosmic` elements (h1, cards, circles, pills) show the iridescence shader
- The shader animates (colors shift over time)
- Moving the mouse affects the shader (if the shader uses u_mouse)
- Renderer badge shows "overlay"

- [ ] **Step 3: Verify shader swapping**

Change the shader dropdown to "Plasma", then "Noise Field".
Expected: Each shader renders correctly through the `.cosmic` elements.

- [ ] **Step 4: Verify post-processing**

Toggle bloom on/off. Toggle interlace. Toggle chromatic aberration.
Expected: Each effect applies and removes cleanly. Bloom makes bright areas glow. Interlace adds scanlines. Chromatic aberration splits RGB channels.

- [ ] **Step 5: Verify Canvas API renderer (Chrome Canary only)**

Open Chrome Canary with `chrome://flags/#canvas-draw-element` enabled.
Switch renderer dropdown to "Canvas API".
Expected: Same visual output but with pixel-perfect masking (text outlines, SVG shapes visible). Badge shows "canvas-api".

- [ ] **Step 6: Test window resize**

Resize the browser window.
Expected: Canvas and shader resize smoothly. Element masks stay aligned.

- [ ] **Step 7: Note findings in `docs/approaches.md`**

Fill in the "What worked" / "What didn't" / "Performance notes" sections based on observations.

- [ ] **Step 8: Commit any fixes**

```bash
git add -A
git commit -m "smoke test fixes and approaches log updates"
```
