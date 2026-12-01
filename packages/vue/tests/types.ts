import { expectTypeOf } from "vitest";
import type { ComputedRef } from "vue";
import { createAbby } from "../src";

// Compiled by tsc. Composables run inside component setup at runtime.
export function checkInference() {
  const abby = createAbby({
    projectId: "types", environments: ["prod"], currentEnvironment: "prod",
    flags: ["beta"], remoteConfig: { price: "Number", label: "String" },
    tests: { treatment: { variants: ["control", "test"] } },
  });
  expectTypeOf(abby.useAbby("treatment").variant).toEqualTypeOf<ComputedRef<"control" | "test">>();
  expectTypeOf(abby.useAbby("treatment", { control: 1, test: 2 }).variant).toEqualTypeOf<ComputedRef<1 | 2>>();
  expectTypeOf(abby.useFeatureFlag("beta")).toEqualTypeOf<ComputedRef<boolean>>();
  expectTypeOf(abby.useRemoteConfig("price")).toEqualTypeOf<ComputedRef<number>>();
  expectTypeOf(abby.useRemoteConfig("label")).toEqualTypeOf<ComputedRef<string>>();
  // @ts-expect-error Unknown flag.
  abby.useFeatureFlag("other");
  // @ts-expect-error Missing a variant.
  abby.useAbby("treatment", { control: 1 });
}
