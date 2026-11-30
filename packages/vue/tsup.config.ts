import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  dts: true,
  external: ["vue"],
  noExternal: ["shared/src/types"],
  clean: true,
  format: ["cjs", "esm"],
  sourcemap: true,
  treeshake: true,
});
