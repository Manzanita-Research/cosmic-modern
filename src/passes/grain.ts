import { createSimplePass, type PostPass } from "../core/post-processing";
import grainFrag from "../shaders/grain.frag";

export interface GrainOptions {
  /** Grain intensity. 0.03–0.08 for subtle, 0.12+ for obvious. Default 0.06. */
  intensity?: number;
}

export function grain(options?: GrainOptions): PostPass {
  const intensity = options?.intensity ?? 0.06;
  let pass: PostPass | null = null;

  return {
    name: "grain",
    render(ctx) {
      if (!pass) {
        pass = createSimplePass(ctx.gl, "grain", grainFrag, () => ({
          u_intensity: intensity,
        }));
      }
      pass.render(ctx);
    },
    destroy(gl) {
      pass?.destroy(gl);
    },
  };
}
