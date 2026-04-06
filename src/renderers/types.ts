export interface CosmicElement {
  el: HTMLElement;
  rect: DOMRect;
  borderRadius: number;
}

export interface CosmicRenderer {
  init(container: HTMLElement, gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): void;
  render(
    elements: CosmicElement[],
    time: number,
    mouse: [number, number],
    outputFramebuffer: WebGLFramebuffer | null,
    customUniforms?: Record<string, import("../core/shader-program").UniformValue>
  ): void;
  destroy(): void;
}
