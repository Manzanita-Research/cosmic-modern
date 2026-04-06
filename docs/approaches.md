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
