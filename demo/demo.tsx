import { createRoot } from "react-dom/client";
import { useEffect, useRef } from "react";
import { DialRoot, useDialKit } from "dialkit";
import "dialkit/styles.css";

import { CosmicPipeline, bloom, interlace, chromaticAberration, grain, type PostPass } from "../src/index";
import type { UniformValue } from "../src/core/shader-program";
import iridescenceSrc from "../src/shaders/iridescence.frag";
import plasmaSrc from "../src/shaders/plasma.frag";
import noiseSrc from "../src/shaders/noise.frag";
import synthSrc from "../src/shaders/synth.frag";

const shaders: Record<string, string> = {
  iridescence: iridescenceSrc,
  plasma: plasmaSrc,
  noise: noiseSrc,
  synth: synthSrc,
};

// Shaders that need custom uniforms
const shaderHasUniforms: Record<string, boolean> = {
  synth: true,
};

function FPS() {
  const ref = useRef<HTMLDivElement>(null);
  const frames = useRef<number[]>([]);

  useEffect(() => {
    let id: number;
    const tick = () => {
      const now = performance.now();
      frames.current.push(now);
      // Keep last 60 timestamps
      while (frames.current.length > 60) frames.current.shift();
      if (ref.current && frames.current.length > 1) {
        const elapsed = now - frames.current[0];
        const fps = ((frames.current.length - 1) / elapsed * 1000).toFixed(0);
        ref.current.textContent = `${fps} fps`;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div
      ref={ref}
      style={{
        position: "fixed", bottom: 12, left: 12,
        fontFamily: "Commit Mono, monospace", fontSize: 12,
        color: "#666", zIndex: 9999, pointerEvents: "none",
      }}
    />
  );
}

function Controls() {
  const pipelineRef = useRef<CosmicPipeline | null>(null);

  const p = useDialKit("Pipeline", {
    shader: {
      type: "select" as const,
      options: ["iridescence", "plasma", "noise", "synth"],
      default: "synth",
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
    synth: {
      contrastR: [0.44, 0.0, 2.0, 0.01],
      contrastG: [0.26, 0.0, 2.0, 0.01],
      contrastB: [0.82, 0.0, 2.0, 0.01],
      oscR: [0.0, 0.0, 2.0, 0.01],
      oscG: [0.3, 0.0, 2.0, 0.01],
      oscB: [0.6, 0.0, 2.0, 0.01],
      phaseR: [0.0, 0.0, 6.28, 0.01],
      phaseG: [0.32, 0.0, 6.28, 0.01],
      phaseB: [0.69, 0.0, 6.28, 0.01],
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

      const uniforms: Record<string, UniformValue> | undefined =
        shaderHasUniforms[p.shader] ? {
          u_contrast: [p.synth.contrastR, p.synth.contrastG, p.synth.contrastB] as [number, number, number],
          u_osc: [p.synth.oscR, p.synth.oscG, p.synth.oscB] as [number, number, number],
          u_phase: [p.synth.phaseR, p.synth.phaseG, p.synth.phaseB] as [number, number, number],
        } : undefined;

      const pipeline = new CosmicPipeline({
        shader: shaders[p.shader],
        post: passes,
        renderer: p.renderer as "auto" | "overlay" | "canvas-api",
        uniforms,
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
    p.synth.contrastR, p.synth.contrastG, p.synth.contrastB,
    p.synth.oscR, p.synth.oscG, p.synth.oscB,
    p.synth.phaseR, p.synth.phaseG, p.synth.phaseB,
  ]);

  return <DialRoot position="top-right" />;
}

const root = createRoot(document.getElementById("dialkit-root")!);
root.render(<><FPS /><Controls /></>);
