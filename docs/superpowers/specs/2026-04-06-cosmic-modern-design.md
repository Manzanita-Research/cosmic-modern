# Cosmic Modern — Design Spec

**Date:** 2026-04-06
**Status:** Draft
**Project:** cosmic-modern (Manzanita Research)

## Summary

A library that lets any DOM element use a global WebGL shader as its fill color. The shader runs once in world coordinates; elements with the `.cosmic` class become windows into it. A composable post-processing chain (bloom, interlace, etc.) applies to the final output.

Two renderer backends implement the same interface:
- **Canvas API renderer** — uses the new HTML-in-Canvas API (`layoutsubtree`, `texElementImage2D`, `onpaint`). Chrome Canary behind `chrome://flags/#canvas-draw-element`.
- **Overlay renderer** — full-screen canvas behind DOM, `ResizeObserver` syncs element positions to shader uniforms. Works in all browsers today.

Both approaches are built and demoed side-by-side for a future blog post comparing them.

## Motivation

In Figma, masking a group of elements over a full-screen shader is trivial — the UI is just a group that clips into the shader. On the web, this has historically required per-element hacks: `mix-blend-mode`, element-specific canvas backgrounds, CSS `background-clip`. None of these give you a single global shader in world coordinates that arbitrary elements can window into, with composable post-processing on top.

The new HTML-in-Canvas API changes this. We're building both the new API approach and a cross-browser fallback to compare them.

## Architecture

### Core Pipeline

```
CosmicShader (GLSL) → Renderer (mask + composite) → PostProcessingChain → Screen
```

#### `CosmicPipeline`

Main entry point. Accepts a shader, post-processing passes, and renderer preference.

```ts
const cosmic = new CosmicPipeline({
  shader: iridescenceShader,       // GLSL fragment shader string
  post: [bloom(), interlace()],    // ordered post-processing passes
  renderer: 'auto',               // 'canvas-api' | 'overlay' | 'auto'
});

cosmic.mount(document.body);
cosmic.destroy();
```

- `'auto'` tries Canvas API first (feature-detect `texElementImage2D`), falls back to overlay.
- `mount()` creates the canvas, starts the render loop, observes `.cosmic` elements.
- `destroy()` tears everything down.

#### Shader Contract

User-provided shaders are fragment shader bodies. The pipeline wraps them with standard uniforms:

```glsl
uniform vec2 u_resolution;   // canvas size in pixels
uniform float u_time;         // seconds since mount
uniform vec2 u_mouse;         // cursor position (pixels, top-left origin)
```

The shader must write to `gl_FragColor`. The pipeline provides `uv` (0-1, bottom-left origin) as a varying from a built-in fullscreen quad vertex shader (`composite.vert`).

Example shader:

```glsl
void main() {
  vec3 col = 0.5 + 0.5 * cos(u_time + uv.xyx + vec3(0, 2, 4));
  gl_FragColor = vec4(col, 1.0);
}
```

### Renderers

Both renderers implement the same interface:

```ts
interface CosmicRenderer {
  init(container: HTMLElement, gl: WebGL2RenderingContext): void;
  update(elements: CosmicElement[]): void;  // called each frame
  destroy(): void;
}
```

#### Canvas API Renderer

1. Creates `<canvas layoutsubtree>` as the container. All DOM content must be descendants of this canvas element — the canvas effectively replaces your page's root container. This is a structural requirement of the API.
2. On `canvas.onpaint`, uploads each `.cosmic` element as a texture via `texElementImage2D()`.
3. Fragment shader:
   - Runs the user's generative shader at world UV coordinates.
   - For each `.cosmic` element texture: where the element has alpha > 0, output the shader color. Where alpha = 0, output the page background.
4. Supports arbitrary element shapes (border-radius, SVG paths, text) because masking is pixel-based.

**Compositing logic (fragment shader):**
```glsl
vec4 shaderColor = userShader(worldUV);
vec4 elementTex = texture2D(u_element, elementUV);
gl_FragColor = mix(backgroundColor, shaderColor, elementTex.a);
```

#### Overlay Renderer

1. Creates a full-screen `<canvas>` with `position: fixed; z-index: -1`.
2. `ResizeObserver` + scroll listener tracks bounding rects of all `.cosmic` elements.
3. Element rects are uploaded as a uniform array (max ~64 elements).
4. Fragment shader:
   - Runs the user's generative shader at world UV coordinates.
   - For each rect: if the current pixel is inside the rect, output the shader color. Otherwise, discard/transparent.
   - Supports `border-radius` via SDF rounding in the shader.
5. `.cosmic` elements need `background: transparent` so the canvas shows through. The library injects a stylesheet rule (`.cosmic { background: transparent !important; }`) on mount so the user doesn't have to remember this.

**Limitations vs Canvas API:**
- Masks are rect-based (with border-radius SDF), not pixel-perfect.
- 1-frame lag on scroll/resize (observer callback timing).
- Max element count bounded by uniform array size.
- Cannot mask with arbitrary SVG shapes or text outlines.

**Future optimization:** Pretext for text elements — compute layout in pure JS, render text directly into WebGL. Eliminates reflow and scroll lag for text.

### Post-Processing Chain

Ping-pong framebuffer architecture. Each pass is a fragment shader that reads the previous pass's output.

```ts
// Built-in passes
bloom(options?: { threshold?: number; intensity?: number; radius?: number })
interlace(options?: { lineWidth?: number; opacity?: number })
chromaticAberration(options?: { offset?: number })

// Custom pass — just provide a fragment shader
customPass(fragmentShader: string, uniforms?: Record<string, UniformValue>)
```

**How it works:**
1. Main shader + masking renders to FBO A.
2. Pass 1 (e.g., bloom) reads FBO A, writes to FBO B.
3. Pass 2 (e.g., interlace) reads FBO B, writes to FBO A.
4. Final pass writes to the screen framebuffer.

Two FBOs alternate. Each pass receives:
```glsl
uniform sampler2D u_input;    // previous pass output
uniform vec2 u_resolution;    // canvas size
uniform float u_time;         // animation time
```

Bloom uses a multi-pass approach internally:
1. Brightness threshold extract
2. Horizontal Gaussian blur
3. Vertical Gaussian blur
4. Additive blend with original

This requires 2 additional internal FBOs for the blur passes (4 total FBOs for the bloom effect).

### Element Discovery

Both renderers discover `.cosmic` elements via:

```ts
// Initial scan
container.querySelectorAll('.cosmic')

// Live updates
new MutationObserver(mutations => {
  // watch for class changes and added/removed elements
})
```

For the Canvas API renderer, elements must be descendants of the `<canvas>`. For the overlay renderer, elements can be anywhere in the document.

## Demo Page

A single `demo/index.html` with:

- A layout of mixed `.cosmic` elements: headings, cards with border-radius, SVG circles, small UI elements
- A toggle in the corner to switch between Canvas API and Overlay renderers
- A dropdown to swap shaders (iridescence, plasma, noise field)
- A post-processing controls panel (toggle bloom, interlace, adjust params)
- Dark background so the shader pops

The demo doubles as the comparison material for the blog post.

## Starter Shaders

### Iridescence

Smooth color cycling based on position and time. Thin-film interference simulation using dot product of view angle and surface normal, mapped through a spectral palette.

### Plasma

Classic plasma effect — sum of sines at different frequencies and phases.

### Noise Field

Simplex noise at multiple octaves, with slow drift. Good for organic, lava-lamp-like backgrounds.

## Project Setup

- **Bundler:** Vite
- **Language:** TypeScript (vanilla, no framework)
- **Package manager:** Bun
- **Output:** ES module library + demo page
- **GLSL:** Imported as strings via vite-plugin-glsl (or raw imports)

## File Structure

```
cosmic-modern/
├── src/
│   ├── core/
│   │   ├── pipeline.ts            # CosmicPipeline — main entry point
│   │   ├── shader-program.ts      # WebGL program compilation/linking
│   │   └── post-processing.ts     # Pass chain + ping-pong FBOs
│   ├── renderers/
│   │   ├── types.ts               # CosmicRenderer interface
│   │   ├── canvas-api.ts          # layoutsubtree + texElementImage2D
│   │   └── overlay.ts             # ResizeObserver + full-screen canvas
│   ├── shaders/
│   │   ├── iridescence.frag       # iridescence shader
│   │   ├── plasma.frag            # plasma shader
│   │   ├── noise.frag             # noise field shader
│   │   ├── bloom.frag             # bloom post-process
│   │   ├── blur.frag              # gaussian blur (used by bloom)
│   │   ├── interlace.frag         # scanline post-process
│   │   ├── chromatic.frag         # chromatic aberration
│   │   ├── composite.vert         # shared fullscreen quad vertex shader
│   │   └── mask.frag              # element masking (canvas-api renderer)
│   ├── passes/
│   │   ├── bloom.ts               # bloom pass factory
│   │   ├── interlace.ts           # interlace pass factory
│   │   ├── chromatic-aberration.ts # chromatic aberration factory
│   │   └── custom.ts              # custom pass wrapper
│   └── index.ts                   # public API exports
├── demo/
│   ├── index.html                 # demo page
│   └── demo.ts                    # demo controls + setup
├── docs/
│   └── approaches.md              # blog post log: both approaches compared
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Open Questions (Resolved)

- **Renderer selection:** `'auto'` with feature detection. Demo page has a manual toggle.
- **Element opt-in:** `.cosmic` CSS class.
- **Framework:** Vite + vanilla TS, no React.
- **Pretext integration:** Deferred to v2 as an optimization for the overlay renderer's text handling.

## Non-Goals for v1

- React/framework bindings
- Server-side rendering
- npm package publishing
- Mobile/touch interaction
- Multiple simultaneous shaders (one global shader per pipeline)
- Animated transitions between shaders
