import type { PostPass, PostPassContext } from "../core/post-processing";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import extractFrag from "../shaders/mist-extract.frag";
import blurFrag from "../shaders/blur.frag";
import combineFrag from "../shaders/mist-combine.frag";

export interface MistOptions {
  /** Brightness threshold for glow extraction. Lower = more glow. Default 0.05. */
  threshold?: number;
  /** Glow intensity. Default 0.6. */
  intensity?: number;
  /** Blur radius per iteration. Default 20. */
  radius?: number;
  /** How much to soften/lift the image. 0 = subtle, 1 = dreamy. Default 0.4. */
  softness?: number;
  /** Number of blur iterations. More = wider spread. Default 6. */
  iterations?: number;
}

function createFBO(gl: WebGL2RenderingContext, w: number, h: number) {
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

export function mist(options?: MistOptions): PostPass {
  const threshold = options?.threshold ?? 0.05;
  const intensity = options?.intensity ?? 0.6;
  const radius = options?.radius ?? 20.0;
  const softness = options?.softness ?? 0.4;
  const iterations = options?.iterations ?? 6;

  let extractProgram: WebGLProgram;
  let blurProgram: WebGLProgram;
  let combineProgram: WebGLProgram;
  let initialized = false;

  // 1/8 resolution for very wide, soft spread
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
    const qw = Math.max(1, (w / 8) | 0);
    const qh = Math.max(1, (h / 8) | 0);
    if (dsA && dsWidth === qw && dsHeight === qh) return;
    if (dsA) { gl.deleteFramebuffer(dsA.fbo); gl.deleteTexture(dsA.tex); }
    if (dsB) { gl.deleteFramebuffer(dsB.fbo); gl.deleteTexture(dsB.tex); }
    dsA = createFBO(gl, qw, qh);
    dsB = createFBO(gl, qw, qh);
    dsWidth = qw;
    dsHeight = qh;
  }

  return {
    name: "mist",
    render(ctx: PostPassContext) {
      const { gl, inputTexture, resolution, quad } = ctx;
      ensureInit(gl);
      ensureDS(gl, resolution[0], resolution[1]);

      // Extract with soft threshold → dsA
      gl.bindFramebuffer(gl.FRAMEBUFFER, dsA!.fbo);
      gl.viewport(0, 0, dsWidth, dsHeight);
      gl.useProgram(extractProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, extractProgram, "u_input", 0);
      setUniforms(gl, extractProgram, { u_threshold: threshold });
      drawFullscreenQuad(gl, quad);

      // Wide blur at 1/8 res — each pixel covers 8x the area
      gl.useProgram(blurProgram);
      setUniformInt(gl, blurProgram, "u_input", 0);
      setUniforms(gl, blurProgram, {
        u_resolution: [dsWidth, dsHeight] as [number, number],
      });

      for (let i = 0; i < iterations; i++) {
        const iterRadius = radius * (1 + i * 0.7);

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

      // Screen-blend combine at full res
      gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.outputFramebuffer);
      gl.viewport(0, 0, resolution[0], resolution[1]);
      gl.useProgram(combineProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, combineProgram, "u_input", 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, dsA!.tex);
      setUniformInt(gl, combineProgram, "u_glow", 1);
      setUniforms(gl, combineProgram, {
        u_intensity: intensity,
        u_softness: softness,
      });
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
