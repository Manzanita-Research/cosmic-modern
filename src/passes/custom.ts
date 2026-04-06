import { createSimplePass, type PostPass } from "../core/post-processing";
import type { UniformValue } from "../core/shader-program";

export function customPass(
  fragmentShader: string,
  uniforms?: Record<string, UniformValue>
): PostPass {
  let pass: PostPass | null = null;

  return {
    name: "custom",
    render(ctx) {
      if (!pass) {
        pass = createSimplePass(ctx.gl, "custom", fragmentShader, uniforms ? () => uniforms : undefined);
      }
      pass.render(ctx);
    },
    destroy(gl) {
      pass?.destroy(gl);
    },
  };
}
