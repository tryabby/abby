import { expectTypeOf } from "vitest";
import { createAbby } from "../src";

// Compiled by tsc, never invoked outside a component's setup.
export function checkTypes() {
  const { useAbby, useFeatureFlag, useRemoteConfig } = createAbby({
    projectId: "demo",
    currentEnvironment: "test",
    environments: ["test"],
    flags: ["paid"],
    tests: { cta: { variants: ["A", "B"] } },
    remoteConfig: { limit: "Number", title: "String" },
  });
  expectTypeOf(useFeatureFlag("paid").value).toEqualTypeOf<boolean>();
  expectTypeOf(useRemoteConfig("limit").value).toEqualTypeOf<number>();
  expectTypeOf(useRemoteConfig("title").value).toEqualTypeOf<string>();
  expectTypeOf(useAbby("cta").variant.value).toEqualTypeOf<
    "A" | "B" | undefined
  >();
  const mapped = useAbby("cta", { A: 1, B: 2 });
  expectTypeOf(mapped.variant.value).toEqualTypeOf<1 | 2 | undefined>();
  expectTypeOf(mapped.onAct).toEqualTypeOf<() => void>();
  // @ts-expect-error missing variant B
  useAbby("cta", { A: 1 });
  // @ts-expect-error unknown experiment
  useAbby("other");
  // @ts-expect-error unknown flag
  useFeatureFlag("other");
  // @ts-expect-error unknown config
  useRemoteConfig("other");
}
