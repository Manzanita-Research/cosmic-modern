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

      const [extractFBO, extractTex] = ctx.allocateTempFBO();
      const [blurFBO, blurTex] = ctx.allocateTempFBO();

      // Extract bright pixels
      gl.bindFramebuffer(gl.FRAMEBUFFER, extractFBO);
      gl.viewport(0, 0, resolution[0], resolution[1]);
      gl.useProgram(extractProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, extractProgram, "u_input", 0);
      setUniforms(gl, extractProgram, { u_threshold: threshold });
      drawFullscreenQuad(gl, quad);

      // Horizontal blur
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

      // Vertical blur
      gl.bindFramebuffer(gl.FRAMEBUFFER, extractFBO);
      gl.useProgram(blurProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, blurTex);
      setUniforms(gl, blurProgram, {
        u_direction: [0.0, 1.0] as [number, number],
      });
      drawFullscreenQuad(gl, quad);

      // Combine — use ctx.outputFramebuffer to write to the chain's output
      gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.outputFramebuffer);
      gl.viewport(0, 0, resolution[0], resolution[1]);
      gl.useProgram(combineProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, inputTexture);
      setUniformInt(gl, combineProgram, "u_input", 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, extractTex);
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
