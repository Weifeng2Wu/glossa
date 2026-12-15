import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The portal is a static single-page app served by Workers Static Assets; `/v1/*` goes to
// the worker. In `pnpm dev:web` the API is proxied to a local `wrangler dev`.
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Keep every asset a file so the CSP never needs data: or inline sources.
    assetsInlineLimit: 0,
  },
  server: {
    proxy: { "/v1": "http://127.0.0.1:8787" },
  },
});
