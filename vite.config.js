import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    rolldownOptions: {
      input: ["index.html", "pipeline.js"],
      preserveEntrySignatures: "strict",
      output: {entryFileNames: chunk => chunk.name === "pipeline" ? "pipeline.js" : "assets/[name]-[hash].js"},
    },
  },
  server: {host: "0.0.0.0", port: 8742},
  preview: {host: "0.0.0.0", port: 8742, strictPort: true},
});
