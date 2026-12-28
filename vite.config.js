import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  define: {
    __APP_COMMIT__: JSON.stringify((process.env.APP_COMMIT || "").slice(0, 7))
  },
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8088"
    }
  },
  preview: {
    port: 4173
  }
});
