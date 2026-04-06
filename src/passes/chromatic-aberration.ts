import { createSimplePass, type PostPass } from "../core/post-processing";
import chromaticFrag from "../shaders/chromatic.frag";

export interface ChromaticAberrationOptions {
  offset?: number;
}

export function chromaticAberration(options?: ChromaticAberrationOptions): PostPass {
  const offset = options?.offset ?? 3.0;
  let pass: PostPass | null = null;

  return {
    name: "chromaticAberration",
    render(ctx) {
      if (!pass) {
        pass = createSimplePass(ctx.gl, "chromaticAberration", chromaticFrag, () => ({
          u_offset: offset,
        }));
      }
      pass.render(ctx);
    },
    destroy(gl) {
      pass?.destroy(gl);
    },
  };
}
