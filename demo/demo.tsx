import { createRoot } from "react-dom/client";
import { useEffect, useRef } from "react";
import { DialRoot, useDialKit } from "dialkit";
import "dialkit/styles.css";

import {
  CosmicPipeline,
  bloom,
  mist,
  interlace,
  chromaticAberration,
  grain,
  type PostPass,
} from "../src/index";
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
        const fps = (((frames.current.length - 1) / elapsed) * 1000).toFixed(0);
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
        position: "fixed",
        bottom: 12,
        left: 12,
        fontFamily: "Commit Mono, monospace",
        fontSize: 12,
        color: "#666",
        zIndex: 9999,
        pointerEvents: "none",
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
      threshold: [0.45, 0.0, 1.0, 0.01],
      intensity: [2.2, 0.0, 8.0, 0.1],
      radius: [19, 1, 40, 1],
      iterations: [2, 1, 8, 1],
    },
    mist: {
      enabled: true,
      threshold: [0.11, 0.0, 0.5, 0.01],
      intensity: [0.5, 0.0, 2.0, 0.05],
      radius: [17, 4, 40, 1],
      softness: [0.35, 0.0, 1.0, 0.05],
      iterations: [4, 1, 10, 1],
    },
    interlace: {
      enabled: true,
      lineWidth: [2, 1, 8, 0.5],
      opacity: [0.2, 0.0, 1.0, 0.01],
    },
    grain: {
      enabled: true,
      intensity: [0.21, 0.0, 0.3, 0.005],
    },
    chromatic: {
      enabled: false,
      offset: [0, 0.0, 20.0, 0.5],
    },
    contrast: {
      r: [0.436406, 0.0, 3.0, 0.01],
      g: [0.261114, 0.0, 3.0, 0.01],
      b: [0.8199, 0.0, 3.0, 0.01],
    },
    osc: {
      r: [0.0, 0.0, 4.0, 0.01],
      g: [0.3, 0.0, 4.0, 0.01],
      b: [0.6, 0.0, 4.0, 0.01],
    },
    phase: {
      r: [0.0, 0.0, 6.28, 0.01],
      g: [0.31624, 0.0, 6.28, 0.01],
      b: [0.693138, 0.0, 6.28, 0.01],
    },
  });

  // Full rebuild only when shader or renderer changes
  useEffect(() => {
    try {
      pipelineRef.current?.destroy();

      const pipeline = new CosmicPipeline({
        shader: shaders[p.shader],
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
  }, [p.shader, p.renderer]);

  // Live-update post-processing passes (no rebuild)
  useEffect(() => {
    if (!pipelineRef.current) return;
    const passes: PostPass[] = [];
    if (p.bloom.enabled) {
      passes.push(
        bloom({
          threshold: p.bloom.threshold,
          intensity: p.bloom.intensity,
          radius: p.bloom.radius,
          iterations: p.bloom.iterations,
        }),
      );
    }
    if (p.mist.enabled) {
      passes.push(
        mist({
          threshold: p.mist.threshold,
          intensity: p.mist.intensity,
          radius: p.mist.radius,
          softness: p.mist.softness,
          iterations: p.mist.iterations,
        }),
      );
    }
    if (p.interlace.enabled) {
      passes.push(
        interlace({
          lineWidth: p.interlace.lineWidth,
          opacity: p.interlace.opacity,
        }),
      );
    }
    if (p.grain.enabled) {
      passes.push(grain({ intensity: p.grain.intensity }));
    }
    if (p.chromatic.enabled) {
      passes.push(chromaticAberration({ offset: p.chromatic.offset }));
    }
    pipelineRef.current.setPost(passes);
  }, [
    p.bloom.enabled,
    p.bloom.threshold,
    p.bloom.intensity,
    p.bloom.radius,
    p.bloom.iterations,
    p.mist.enabled,
    p.mist.threshold,
    p.mist.intensity,
    p.mist.radius,
    p.mist.softness,
    p.mist.iterations,
    p.interlace.enabled,
    p.interlace.lineWidth,
    p.interlace.opacity,
    p.grain.enabled,
    p.grain.intensity,
    p.chromatic.enabled,
    p.chromatic.offset,
  ]);

  // Live-update shader uniforms (no rebuild)
  useEffect(() => {
    if (!pipelineRef.current || !shaderHasUniforms[p.shader]) return;
    pipelineRef.current.setUniforms({
      u_contrast: [p.contrast.r, p.contrast.g, p.contrast.b] as [number, number, number],
      u_osc: [p.osc.r, p.osc.g, p.osc.b] as [number, number, number],
      u_phase: [p.phase.r, p.phase.g, p.phase.b] as [number, number, number],
    });
  }, [
    p.shader,
    p.contrast.r, p.contrast.g, p.contrast.b,
    p.osc.r, p.osc.g, p.osc.b,
    p.phase.r, p.phase.g, p.phase.b,
  ]);

  return <DialRoot position="top-right" />;
}

const root = createRoot(document.getElementById("dialkit-root")!);
root.render(
  <>
    <FPS />
    <Controls />
  </>,
);
