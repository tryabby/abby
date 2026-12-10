import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/nuxt.ts"],
  dts: true,
  clean: true,
  format: ["cjs", "esm"],
  sourcemap: true,
  treeshake: true,
  external: ["vue", "@nuxt/kit"],
});
