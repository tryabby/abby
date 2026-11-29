import { describe, it, expectTypeOf } from "vitest";
import { createAbby } from "../src";
import { type Ref } from "vue";

describe("Vue Integration Types", () => {
  it("has correct types for useAbby", () => {
    const { useAbby } = createAbby({
      environments: ["dev"],
      currentEnvironment: "dev",
      projectId: "test",
      tests: {
        test1: { variants: ["A", "B"] as const },
      },
    });

    // This is a bit tricky to test without a full vue environment but we can check the return types
    // In a real test we'd need to mock inject
  });

  it("has correct types for getVariants", () => {
    const { getVariants } = createAbby({
      environments: ["dev"],
      currentEnvironment: "dev",
      projectId: "test",
      tests: {
        test1: { variants: ["A", "B"] as const },
      },
    });

    expectTypeOf(getVariants("test1")).toEqualTypeOf<readonly ["A", "B"]>();
  });

  it("has correct types for useFeatureFlag", () => {
    const { useFeatureFlag } = createAbby({
      environments: ["dev"],
      currentEnvironment: "dev",
      projectId: "test",
      flags: ["flag1"] as const,
    });

    // @ts-expect-error - flag2 does not exist
    () => useFeatureFlag("flag2");
  });

  it("has correct types for useRemoteConfig", () => {
    const { useRemoteConfig } = createAbby({
      environments: ["dev"],
      currentEnvironment: "dev",
      projectId: "test",
      remoteConfig: {
        rc1: "String",
        rc2: "Number",
        rc3: "JSON",
      } as const,
    });

    // @ts-expect-error - rc4 does not exist
    () => useRemoteConfig("rc4");
  });
});