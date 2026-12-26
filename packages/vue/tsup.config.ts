import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  dts: true,
  clean: true,
  format: ["cjs", "esm"],
  sourcemap: true,
  treeshake: true,
  external: ["vue"],
});
