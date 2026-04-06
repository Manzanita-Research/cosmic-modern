# Canvas API Renderer — Debugging State

## Status (2026-04-06)

The **overlay renderer works perfectly** — iridescent shaders rendering through `.cosmic` elements with bloom, interlace, chromatic aberration. DialKit controls wired up.

The **Canvas API renderer** is partially working:
- ✅ Shader compiles and renders fullscreen (no masking)
- ✅ `isCanvasAPIAvailable()` returns true in Chrome Canary with flag
- ✅ `onpaint` callback is set up
- ❌ Element masking not working — `texElementImage2D` may not be uploading element textures (elementCount stays 0, fallback renders shader fullscreen)
- ⚠️ Feedback loop warnings (GL_INVALID_OPERATION) appear but DON'T block rendering — they're cosmetic

## Key Discoveries

### 1. Feedback loop is non-blocking
The "Feedback loop formed between Framebuffer and active Texture" warning does NOT prevent rendering. We spent many iterations trying to fix it, but the real reason the page was blank was `mask = 0` making everything transparent. Fixed in commit `9e7b24e`.

### 2. vite-plugin-glsl strips comments
GLSL comments (`// placeholder`) are removed by the plugin. We switched to a dummy function stub for shader injection: `vec4 cosmicShader(vec2 uv, vec2 res, float t, vec2 m) { return vec4(0.0); }` which gets replaced at runtime.

### 3. ElementObserver must create ResizeObserver before scan()
The constructor was calling `scan()` before `this.resizeObserver` was assigned, causing a crash. Fixed by reordering.

### 4. User shader wrapping
User shaders have `void main()` with helper functions before it. The `wrapUserShader` function extracts helpers, renames `main()` to `cosmicShader()`, remaps uniforms, and replaces `gl_FragColor` with a return variable.

### 5. WICG example pattern
From `WICG/html-in-canvas/Examples/webGL.html`:
- Single canvas with `layoutsubtree`
- `texElementImage2D` called ONCE in `onpaint` (not every frame)
- Normal `requestAnimationFrame` render loop after that
- Renders directly to default framebuffer (no FBOs)
- The drawn element (`draw_element`) is a **direct child** of the canvas

### 6. Direct children requirement
The spec says: "The element must be a direct child of the `<canvas>`." Our `.cosmic` elements are nested: `canvas > .layout > .card-grid > .card.cosmic`. This might be why `texElementImage2D` fails silently.

## Fix applied (2026-04-06)

**Root cause confirmed**: `texElementImage2D` only works on direct children of the canvas. The code was uploading nested `.cosmic` elements (`canvas > .layout > .card-grid > .card.cosmic`) which failed silently.

**Solution**: Upload the `.layout` container (direct child of canvas) as a single mask texture instead of per-element textures. Injected CSS gives `.cosmic` elements white backgrounds so they appear with alpha=1 in the captured texture. The composite shader uses that alpha as the mask. With `layoutsubtree`, the canvas WebGL output replaces the visual rendering — users see the shader, not the white fills.

## Still outstanding

- **Post-processing feedback loop** — the warnings come from the post-processing FBO chain reading textures derived from `texElementImage2D`. Non-blocking but noisy. Could suppress by skipping post-processing for canvas-api renderer, or by using a separate GL context for post-processing.
- **Verify onpaint fires reliably** — if masking still doesn't work, add `console.log` in the onpaint callback to confirm it fires.

## Architecture

```
Pipeline (src/core/pipeline.ts)
  → creates canvas + WebGL2 context
  → chooses renderer (canvas-api or overlay)
  → creates PostProcessingChain
  → creates ElementObserver (MutationObserver + ResizeObserver)
  → tick loop: renderer.render() → postChain.execute()

Canvas API Renderer (src/renderers/canvas-api.ts)
  → canvas has layoutsubtree, DOM children moved inside
  → onpaint uploads element textures via texElementImage2D
  → render() draws shader masked by element alpha
  → composite shader: shader color * element alpha

Overlay Renderer (src/renderers/overlay.ts)  
  → full-screen canvas behind DOM (z-index: -1)
  → ResizeObserver tracks .cosmic element rects
  → shader masks using SDF rounded rects

Post-Processing (src/core/post-processing.ts)
  → ping-pong FBOs (RGBA16F for HDR)
  → bloom: extract → h-blur → v-blur → combine (uses allocateTempFBO)
  → interlace, chromatic aberration: simple passes via createSimplePass
```

## Files to read
- `src/renderers/canvas-api.ts` — the renderer being debugged
- `src/shaders/canvas-api-composite.frag` — the masking shader
- `src/core/pipeline.ts` — how render() and tick() work
- `demo/demo.tsx` — React + DialKit controls
- `docs/superpowers/specs/2026-04-06-cosmic-modern-design.md` — original spec

## Dev server
Run `bunx vite --port 5200` from project root. Demo at localhost:5200.
Canvas API renderer is the default in the demo dropdown.
