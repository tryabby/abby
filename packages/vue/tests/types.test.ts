import { assertType } from "vitest";
import { createAbby } from "../src/index";
import { clearCookies, mountHook } from "./helpers";

const OLD_ENV = process.env;

beforeEach(() => {
  clearCookies();
  vi.resetModules(); // Most important - it clears the cache
  process.env = { ...OLD_ENV }; // Make a copy
});

afterAll(() => {
  process.env = OLD_ENV; // Restore old environment
});

describe("useAbby", () => {
  it("returns the correct types", () => {
    const test2Variants = [
      "SimonsText",
      "MatthiasText",
      "TomsText",
      "TimsText",
    ] as const;

    const { AbbyProvider, useAbby } = createAbby({
      environments: ["", "test"],
      currentEnvironment: "a",
      projectId: "123",
      tests: {
        test: { variants: ["ONLY_ONE_VARIANT"] },
        test2: {
          variants: test2Variants,
        },
      },
    });

    const { wrapper, result } = mountHook(AbbyProvider, () => useAbby("test"));
    assertType<"ONLY_ONE_VARIANT">(result.current.variant.value);
    expect(result.current.variant.value).toBeDefined();

    const { wrapper: wrapper2, result: result2 } = mountHook(AbbyProvider, () =>
      useAbby("test2")
    );
    assertType<(typeof test2Variants)[number]>(result2.current.variant.value);
    expect(result2.current.variant.value).toBeDefined();

    wrapper.unmount();
    wrapper2.unmount();
  });
});

describe("useFeatureFlag", () => {
  it("returns the correct types", () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: ["", "test"],
      currentEnvironment: "a",
      projectId: "123",
      flags: ["test"],
    });

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useFeatureFlag("test")
    );

    expectTypeOf(result.current.value).toEqualTypeOf<boolean>();
    expectTypeOf(useFeatureFlag).parameter(0).toEqualTypeOf<"test">();

    wrapper.unmount();
  });
});

describe("getVariants", () => {
  it("has the correct types", () => {
    const { getVariants } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      flags: ["test"],
      settings: {
        flags: {
          devOverrides: {
            test: true,
          },
        },
      },
      tests: {
        test: {
          variants: ["ONLY_ONE_VARIANT"],
        },
      },
    });

    expectTypeOf(getVariants("test")).toEqualTypeOf<
      readonly ["ONLY_ONE_VARIANT"]
    >();
  });
});

describe("useRemoteConfig", () => {
  it("uses correct typings", () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      remoteConfig: {
        stringRc: "String",
        numberRc: "Number",
        jsonRc: "JSON",
      },
    });

    expectTypeOf(useRemoteConfig)
      .parameter(0)
      .toEqualTypeOf<"stringRc" | "numberRc" | "jsonRc">();

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useRemoteConfig("stringRc")
    );
    expectTypeOf(result.current.value).toEqualTypeOf<string>();

    const { wrapper: wrapper2, result: result2 } = mountHook(AbbyProvider, () =>
      useRemoteConfig("numberRc")
    );
    expectTypeOf(result2.current.value).toEqualTypeOf<number>();

    const { wrapper: wrapper3, result: result3 } = mountHook(AbbyProvider, () =>
      useRemoteConfig("jsonRc")
    );
    expectTypeOf(result3.current.value).toEqualTypeOf<
      Record<string, unknown>
    >();

    wrapper.unmount();
    wrapper2.unmount();
    wrapper3.unmount();
  });
});
