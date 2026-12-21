import { defineConfig } from "vite";
import groups from "./src/usage-events.json";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "usage-markers",
      generateBundle() {
        for (const name of Object.values(groups).flat()) {
          this.emitFile({
            type: "asset",
            fileName: "_events/" + name,
            source: "ok\n",
          });
        }
      },
    },
  ],
  server: {
    host: true,
    port: 5174,
  },
  preview: {
    host: true,
    port: 4174,
  },
});
