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
  /** Number of blur iterations — more = wider, softer glow. Default 4. */
  iterations?: number;
}

function createDownsampledFBO(gl: WebGL2RenderingContext, w: number, h: number) {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex };
}

export function bloom(options?: BloomOptions): PostPass {
  const threshold = options?.threshold ?? 0.3;
  const intensity = options?.intensity ?? 2.5;
  const radius = options?.radius ?? 12.0;
  const iterations = options?.iterations ?? 4;

  let extractProgram: WebGLProgram;
  let blurProgram: WebGLProgram;
  let combineProgram: WebGLProgram;
  let initialized = false;

  // Downsampled ping-pong buffers (quarter res)
  let dsA: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null;
  let dsB: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null;
  let dsWidth = 0;
  let dsHeight = 0;

  function ensureInit(gl: WebGL2RenderingContext) {
    if (initialized) return;
    extractProgram = createProgram(gl, quadVert, extractFrag);
    blurProgram = createProgram(gl, quadVert, blurFrag);
    combineProgram = createProgram(gl, quadVert, combineFrag);
    initialized = true;
  }

  function ensureDS(gl: WebGL2RenderingContext, w: number, h: number) {
    // Blur at quarter resolution — 1/4 the pixels, same visual spread
    const qw = Math.max(1, (w / 4) | 0);
    const qh = Math.max(1, (h / 4) | 0);
    if (dsA && dsWidth === qw && dsHeight === qh) return;
    if (dsA) { gl.deleteFramebuffer(dsA.fbo); gl.deleteTexture(dsA.tex); }
    if (dsB) { gl.deleteFramebuffer(dsB.fbo); gl.deleteTexture(dsB.tex); }
    dsA = createDownsampledFBO(gl, qw, qh);
    dsB = createDownsampledFBO(gl, qw, qh);
    dsWidth = qw;
    dsHeight = qh;
  }

  return {
    name: "bloom",
    render(ctx: PostPassContext) {
      const { gl, inputTexture, resolution, quad } = ctx;
      ensureInit(gl);
      ensureDS(gl, resolution[0], resolution[1]);

      // Extract bright pixels → dsA (downsampled via gl.viewport)
      gl.bindFramebuffer(gl.FRAMEBUFFER, dsA!.fbo);
      gl.viewport(0, 0, dsWidth, dsHeight);
      gl.useProgram(extractProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, extractProgram, "u_input", 0);
      setUniforms(gl, extractProgram, { u_threshold: threshold });
      drawFullscreenQuad(gl, quad);

      // Multi-iteration blur at quarter res
      gl.useProgram(blurProgram);
      setUniformInt(gl, blurProgram, "u_input", 0);
      setUniforms(gl, blurProgram, {
        u_resolution: [dsWidth, dsHeight] as [number, number],
      });

      for (let i = 0; i < iterations; i++) {
        // Radius grows per iteration. At quarter res, each pixel covers
        // 4x the area, so effective full-res radius is 4x what we set.
        const iterRadius = radius * (1 + i * 0.5);

        // Horizontal: dsA → dsB
        gl.bindFramebuffer(gl.FRAMEBUFFER, dsB!.fbo);
        gl.viewport(0, 0, dsWidth, dsHeight);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, dsA!.tex);
        setUniforms(gl, blurProgram, {
          u_direction: [1.0, 0.0] as [number, number],
          u_radius: iterRadius,
        });
        drawFullscreenQuad(gl, quad);

        // Vertical: dsB → dsA
        gl.bindFramebuffer(gl.FRAMEBUFFER, dsA!.fbo);
        gl.viewport(0, 0, dsWidth, dsHeight);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, dsB!.tex);
        setUniforms(gl, blurProgram, {
          u_direction: [0.0, 1.0] as [number, number],
          u_radius: iterRadius,
        });
        drawFullscreenQuad(gl, quad);
      }

      // Combine at full res: original + upsampled bloom → output.
      // LINEAR filtering on dsA.tex handles the upsample smoothly.
      gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.outputFramebuffer);
      gl.viewport(0, 0, resolution[0], resolution[1]);
      gl.useProgram(combineProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, combineProgram, "u_input", 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, dsA!.tex);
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
      if (dsA) { gl.deleteFramebuffer(dsA.fbo); gl.deleteTexture(dsA.tex); }
      if (dsB) { gl.deleteFramebuffer(dsB.fbo); gl.deleteTexture(dsB.tex); }
    },
  };
}
