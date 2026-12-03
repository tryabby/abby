/// <reference types="vitest" />

import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [vue()],
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: "./tests/setup.ts",
    // the server suite renders without browser globals, so it needs the node
    // environment instead of jsdom
    environmentMatchGlobs: [["tests/server.test.ts", "node"]],
  },
});
