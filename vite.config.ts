import { defineConfig } from "vite";
import glsl from "vite-plugin-glsl";

export default defineConfig({
  plugins: [glsl()],
  root: "demo",
  build: {
    lib: {
      entry: "../src/index.ts",
      formats: ["es"],
      fileName: "cosmic-modern",
    },
    outDir: "../dist",
  },
});
