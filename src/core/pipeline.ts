import { ElementObserver } from "./element-observer";
import { PostProcessingChain, type PostPass } from "./post-processing";
import { OverlayRenderer } from "../renderers/overlay";
import { CanvasAPIRenderer, isCanvasAPIAvailable } from "../renderers/canvas-api";
import type { CosmicRenderer } from "../renderers/types";
import type { UniformValue } from "./shader-program";

export interface CosmicPipelineOptions {
  shader: string;
  post?: PostPass[];
  renderer?: "canvas-api" | "overlay" | "auto";
  uniforms?: Record<string, UniformValue>;
}

export class CosmicPipeline {
  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private renderer: CosmicRenderer | null = null;
  private postChain: PostProcessingChain | null = null;
  private elementObserver: ElementObserver | null = null;
  private animationId: number = 0;
  private startTime: number = 0;
  private mouse: [number, number] = [0, 0];
  private container: HTMLElement | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(private options: CosmicPipelineOptions) {}

  mount(container: HTMLElement): void {
    this.container = container;
    this.canvas = document.createElement("canvas");
    this.gl = this.canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
    });
    if (!this.gl) throw new Error("WebGL2 not supported");
    this.gl.getExtension("EXT_color_buffer_float");

    const rendererType = this.options.renderer ?? "auto";
    if (rendererType === "canvas-api" || (rendererType === "auto" && isCanvasAPIAvailable())) {
      this.renderer = new CanvasAPIRenderer(this.options.shader);
    } else {
      this.renderer = new OverlayRenderer(this.options.shader);
    }
    this.renderer.init(container, this.gl, this.canvas);
    this.postChain = new PostProcessingChain(this.gl, this.options.post ?? []);
    this.elementObserver = new ElementObserver(container);
    this.handleResize();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    window.addEventListener("mousemove", this.onMouseMove);
    this.startTime = performance.now() / 1000;
    this.tick();
  }

  private handleResize = (): void => {
    if (!this.canvas || !this.gl || !this.postChain) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round(this.canvas.clientWidth * dpr);
    const height = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.postChain.resize(width, height);
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    const dpr = window.devicePixelRatio || 1;
    this.mouse = [e.clientX * dpr, e.clientY * dpr];
  };

  private tick = (): void => {
    if (!this.gl || !this.renderer || !this.postChain || !this.elementObserver) return;
    const time = performance.now() / 1000 - this.startTime;
    this.elementObserver.updateRects();
    const elements = this.elementObserver.getElements();
    const sceneFBO = this.postChain.getSceneFramebuffer();
    this.renderer.render(elements, time, this.mouse, sceneFBO, this.options.uniforms);
    this.postChain.execute(time);
    this.animationId = requestAnimationFrame(this.tick);
  };

  /** Update custom shader uniforms without rebuilding the pipeline. */
  setUniforms(uniforms: Record<string, UniformValue>): void {
    this.options.uniforms = uniforms;
  }

  /** Replace post-processing passes without rebuilding the renderer. */
  setPost(passes: PostPass[]): void {
    if (!this.gl) return;
    this.postChain?.destroy();
    this.postChain = new PostProcessingChain(this.gl, passes);
    if (this.canvas) {
      const dpr = window.devicePixelRatio || 1;
      this.postChain.resize(
        Math.round(this.canvas.clientWidth * dpr),
        Math.round(this.canvas.clientHeight * dpr)
      );
    }
  }

  getRendererType(): "canvas-api" | "overlay" {
    return this.renderer instanceof CanvasAPIRenderer ? "canvas-api" : "overlay";
  }

  destroy(): void {
    cancelAnimationFrame(this.animationId);
    window.removeEventListener("mousemove", this.onMouseMove);
    this.resizeObserver?.disconnect();
    this.elementObserver?.destroy();
    this.postChain?.destroy();
    this.renderer?.destroy();
    this.canvas?.remove();
    this.gl = null;
    this.canvas = null;
    this.renderer = null;
    this.postChain = null;
    this.elementObserver = null;
    this.container = null;
  }
}
