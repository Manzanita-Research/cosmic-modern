import { CosmicPipeline, bloom, interlace, chromaticAberration, type PostPass } from "../src/index";
import iridescenceSrc from "../src/shaders/iridescence.frag";
import plasmaSrc from "../src/shaders/plasma.frag";
import noiseSrc from "../src/shaders/noise.frag";

const shaders: Record<string, string> = {
  iridescence: iridescenceSrc,
  plasma: plasmaSrc,
  noise: noiseSrc,
};

let currentShader = "iridescence";
let currentRenderer: "auto" | "overlay" | "canvas-api" = "auto";
let bloomEnabled = true;
let interlaceEnabled = false;
let chromaticEnabled = false;
let pipeline: CosmicPipeline | null = null;

function buildPasses(): PostPass[] {
  const passes: PostPass[] = [];
  if (bloomEnabled) passes.push(bloom({ threshold: 0.5, intensity: 0.8, radius: 10 }));
  if (interlaceEnabled) passes.push(interlace({ lineWidth: 2, opacity: 0.2 }));
  if (chromaticEnabled) passes.push(chromaticAberration({ offset: 4.0 }));
  return passes;
}

function rebuildPipeline(): void {
  try {
    pipeline?.destroy();

    pipeline = new CosmicPipeline({
      shader: shaders[currentShader],
      post: buildPasses(),
      renderer: currentRenderer,
    });

    pipeline.mount(document.getElementById("content")!);

    const badge = document.getElementById("rendererBadge")!;
    badge.textContent = pipeline.getRendererType();
  } catch (e) {
    console.error("Pipeline error:", e);
  }
}

document.getElementById("shaderSelect")!.addEventListener("change", (e) => {
  currentShader = (e.target as HTMLSelectElement).value;
  rebuildPipeline();
});

document.getElementById("rendererSelect")!.addEventListener("change", (e) => {
  currentRenderer = (e.target as HTMLSelectElement).value as typeof currentRenderer;
  rebuildPipeline();
});

document.getElementById("bloomToggle")!.addEventListener("change", (e) => {
  bloomEnabled = (e.target as HTMLInputElement).checked;
  rebuildPipeline();
});

document.getElementById("interlaceToggle")!.addEventListener("change", (e) => {
  interlaceEnabled = (e.target as HTMLInputElement).checked;
  rebuildPipeline();
});

document.getElementById("chromaticToggle")!.addEventListener("change", (e) => {
  chromaticEnabled = (e.target as HTMLInputElement).checked;
  rebuildPipeline();
});

rebuildPipeline();
