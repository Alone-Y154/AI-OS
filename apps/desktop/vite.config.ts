import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4318,
    strictPort: true,
    proxy: {
      "/v1": {
        target: process.env.VITE_API_URL ?? "http://127.0.0.1:4317",
        changeOrigin: true,
      },
    },
  },
  preview: { port: 4318 },
});
