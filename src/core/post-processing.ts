import { createProgram, setUniforms, setUniformInt, type UniformValue } from "./shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "./fullscreen-quad";
import quadVert from "../shaders/quad.vert";

export interface PostPass {
  name: string;
  render(ctx: PostPassContext): void;
  destroy(gl: WebGL2RenderingContext): void;
}

export interface PostPassContext {
  gl: WebGL2RenderingContext;
  inputTexture: WebGLTexture;
  resolution: [number, number];
  time: number;
  quad: WebGLVertexArrayObject;
  outputFramebuffer: WebGLFramebuffer | null;
  allocateTempFBO(): [WebGLFramebuffer, WebGLTexture];
}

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

  constructor(private gl: WebGL2RenderingContext, passes: PostPass[]) {
    this.passes = passes;
    this.quad = createFullscreenQuad(gl);
  }

  resize(width: number, height: number): void {
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;
    if (this.fbos) {
      destroyFBO(this.gl, this.fbos[0]);
      destroyFBO(this.gl, this.fbos[1]);
    }
    for (const fbo of this.tempFBOs) destroyFBO(this.gl, fbo);
    this.tempFBOs = [];
    this.fbos = [createFBO(this.gl, width, height), createFBO(this.gl, width, height)];
  }

  getSceneFramebuffer(): WebGLFramebuffer | null {
    if (this.passes.length === 0 || !this.fbos) return null;
    return this.fbos[0].framebuffer;
  }

  execute(time: number): void {
    if (this.passes.length === 0 || !this.fbos) return;
    const gl = this.gl;
    let readIndex = 0;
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
        outputFramebuffer: writeTarget,
        allocateTempFBO: () => {
          const fbo = createFBO(gl, this.width, this.height);
          this.tempFBOs.push(fbo);
          return [fbo.framebuffer, fbo.texture];
        },
      };
      this.passes[i].render(ctx);
      if (!isLast) readIndex = 1 - readIndex;
    }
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
