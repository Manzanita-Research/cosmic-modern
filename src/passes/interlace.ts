import { createSimplePass, type PostPass } from "../core/post-processing";
import interlaceFrag from "../shaders/interlace.frag";

export interface InterlaceOptions {
  lineWidth?: number;
  opacity?: number;
}

export function interlace(options?: InterlaceOptions): PostPass {
  const lineWidth = options?.lineWidth ?? 2.0;
  const opacity = options?.opacity ?? 0.15;
  let pass: PostPass | null = null;

  return {
    name: "interlace",
    render(ctx) {
      if (!pass) {
        pass = createSimplePass(ctx.gl, "interlace", interlaceFrag, () => ({
          u_lineWidth: lineWidth,
          u_opacity: opacity,
        }));
      }
      pass.render(ctx);
    },
    destroy(gl) {
      pass?.destroy(gl);
    },
  };
}
