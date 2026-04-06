import { createRoot } from "react-dom/client";
import { useEffect, useRef } from "react";
import { DialRoot, useDialKit } from "dialkit";
import "dialkit/styles.css";

import { CosmicPipeline, bloom, interlace, chromaticAberration, grain, type PostPass } from "../src/index";
import iridescenceSrc from "../src/shaders/iridescence.frag";
import plasmaSrc from "../src/shaders/plasma.frag";
import noiseSrc from "../src/shaders/noise.frag";

const shaders: Record<string, string> = {
  iridescence: iridescenceSrc,
  plasma: plasmaSrc,
  noise: noiseSrc,
};

function Controls() {
  const pipelineRef = useRef<CosmicPipeline | null>(null);

  const p = useDialKit("Pipeline", {
    shader: {
      type: "select" as const,
      options: ["iridescence", "plasma", "noise"],
      default: "iridescence",
    },
    renderer: {
      type: "select" as const,
      options: ["canvas-api", "overlay", "auto"],
      default: "canvas-api",
    },
    bloom: {
      enabled: true,
      threshold: [0.2, 0.0, 1.0, 0.01],
      intensity: [3.0, 0.0, 8.0, 0.1],
      radius: [16, 1, 40, 1],
      iterations: [5, 1, 8, 1],
    },
    interlace: {
      enabled: true,
      lineWidth: [1.5, 1, 8, 0.5],
      opacity: [0.06, 0.0, 1.0, 0.01],
    },
    grain: {
      enabled: true,
      intensity: [0.06, 0.0, 0.3, 0.005],
    },
    chromatic: {
      enabled: false,
      offset: [4.0, 0.0, 20.0, 0.5],
    },
  });

  useEffect(() => {
    try {
      pipelineRef.current?.destroy();

      const passes: PostPass[] = [];
      if (p.bloom.enabled) {
        passes.push(bloom({
          threshold: p.bloom.threshold,
          intensity: p.bloom.intensity,
          radius: p.bloom.radius,
          iterations: p.bloom.iterations,
        }));
      }
      if (p.interlace.enabled) {
        passes.push(interlace({
          lineWidth: p.interlace.lineWidth,
          opacity: p.interlace.opacity,
        }));
      }
      if (p.grain.enabled) {
        passes.push(grain({
          intensity: p.grain.intensity,
        }));
      }
      if (p.chromatic.enabled) {
        passes.push(chromaticAberration({
          offset: p.chromatic.offset,
        }));
      }

      const pipeline = new CosmicPipeline({
        shader: shaders[p.shader],
        post: passes,
        renderer: p.renderer as "auto" | "overlay" | "canvas-api",
      });

      pipeline.mount(document.getElementById("content")!);
      pipelineRef.current = pipeline;
    } catch (e) {
      console.error("Pipeline error:", e);
    }

    return () => {
      pipelineRef.current?.destroy();
      pipelineRef.current = null;
    };
  }, [
    p.shader,
    p.renderer,
    p.bloom.enabled,
    p.bloom.threshold,
    p.bloom.intensity,
    p.bloom.radius,
    p.bloom.iterations,
    p.interlace.enabled,
    p.interlace.lineWidth,
    p.interlace.opacity,
    p.grain.enabled,
    p.grain.intensity,
    p.chromatic.enabled,
    p.chromatic.offset,
  ]);

  return <DialRoot position="top-right" />;
}

const root = createRoot(document.getElementById("dialkit-root")!);
root.render(<Controls />);
