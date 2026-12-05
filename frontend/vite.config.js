import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Backend the dev server proxies /api to. Override with API_TARGET=http://127.0.0.1:8001 npm run dev
const target = process.env.API_TARGET || "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: { port: Number(process.env.PORT) || 5173, proxy: { "/api": target } },
});
