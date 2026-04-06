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

export function bloom(options?: BloomOptions): PostPass {
  const threshold = options?.threshold ?? 0.3;
  const intensity = options?.intensity ?? 2.5;
  const radius = options?.radius ?? 12.0;
  const iterations = options?.iterations ?? 4;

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

      const [fboA, texA] = ctx.allocateTempFBO();
      const [fboB, texB] = ctx.allocateTempFBO();

      // Extract bright pixels → fboA
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
      gl.viewport(0, 0, resolution[0], resolution[1]);
      gl.useProgram(extractProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, extractProgram, "u_input", 0);
      setUniforms(gl, extractProgram, { u_threshold: threshold });
      drawFullscreenQuad(gl, quad);

      // Multi-iteration blur: ping-pong between fboA and fboB.
      // Each iteration grows the radius, giving a wide soft glow.
      gl.useProgram(blurProgram);
      setUniformInt(gl, blurProgram, "u_input", 0);
      setUniforms(gl, blurProgram, { u_resolution: resolution });

      for (let i = 0; i < iterations; i++) {
        const iterRadius = radius * (1 + i * 0.8);

        // Horizontal: fboA → fboB
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texA);
        setUniforms(gl, blurProgram, {
          u_direction: [1.0, 0.0] as [number, number],
          u_radius: iterRadius,
        });
        drawFullscreenQuad(gl, quad);

        // Vertical: fboB → fboA
        gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texB);
        setUniforms(gl, blurProgram, {
          u_direction: [0.0, 1.0] as [number, number],
          u_radius: iterRadius,
        });
        drawFullscreenQuad(gl, quad);
      }

      // Combine: original scene + blurred bloom → output
      gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.outputFramebuffer);
      gl.viewport(0, 0, resolution[0], resolution[1]);
      gl.useProgram(combineProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, combineProgram, "u_input", 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texA);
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
