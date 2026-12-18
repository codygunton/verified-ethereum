import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";

// The site deploys under leanvm.org/formal/; preview serves the same path on every interface.
export default defineConfig({
  base: "/formal/",
  plugins: [react()],
  server: {host: "0.0.0.0", port: 8742},
  preview: {host: "0.0.0.0", port: 8742, strictPort: true},
});
