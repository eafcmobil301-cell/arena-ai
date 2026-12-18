import { defineConfig } from "vite";

export default defineConfig({
  optimizeDeps: {
    // Keep @babylonjs/havok un-bundled so its `new URL("HavokPhysics.wasm", import.meta.url)`
    // keeps resolving to the real .wasm file (pre-bundling breaks that path).
    exclude: ["@babylonjs/havok"],
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: true, // allow Arena live-preview host
  },
  preview: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: false,
  },
});
