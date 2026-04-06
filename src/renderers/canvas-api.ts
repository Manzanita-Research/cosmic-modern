import type { CosmicElement, CosmicRenderer } from "./types";
import { createProgram, setUniforms, setUniformInt } from "../core/shader-program";
import { createFullscreenQuad, drawFullscreenQuad } from "../core/fullscreen-quad";
import quadVert from "../shaders/quad.vert";
import compositeFrag from "../shaders/canvas-api-composite.frag";

const MAX_ELEMENTS = 16;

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

    canvas.setAttribute("layoutsubtree", "");

    while (container.firstChild) {
      if (container.firstChild !== canvas) {
        canvas.appendChild(container.firstChild);
      } else {
        break;
      }
    }
    container.prepend(canvas);

    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";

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

    for (let i = 0; i < count; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.elementTextures[i]);
      (gl as any).texElementImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE,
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

export function isCanvasAPIAvailable(): boolean {
  try {
    const testCanvas = document.createElement("canvas");
    const gl = testCanvas.getContext("webgl2");
    return gl !== null && typeof (gl as any).texElementImage2D === "function";
  } catch {
    return false;
  }
}
