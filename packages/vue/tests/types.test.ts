import { mount } from "@vue/test-utils";
import { type Component, type ComputedRef, defineComponent, h } from "vue";
import { createAbby } from "../src";

const OLD_ENV = process.env;

beforeEach(() => {
  vi.resetModules();
  process.env = { ...OLD_ENV };
});

afterAll(() => {
  process.env = OLD_ENV;
});

function renderComposable<T>(composable: () => T, Provider: Component): T {
  let captured!: T;
  const Child = defineComponent({
    setup() {
      captured = composable();
      return () => null;
    },
  });

  mount(Provider, {
    slots: {
      default: () => h(Child),
    },
  });

  return captured;
}

describe("useAbby types", () => {
  it("returns the correct narrowed variant types", () => {
    const test2Variants = [
      "SimonsText",
      "MatthiasText",
      "TomsText",
      "TimsText",
    ] as const;

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["ONLY_ONE_VARIANT"] },
        test2: {
          variants: test2Variants,
        },
      },
    });

    expectTypeOf(useAbby).parameter(0).toEqualTypeOf<"test" | "test2">();

    const test1Result = renderComposable(() => useAbby("test"), AbbyProvider);
    assertType<ComputedRef<"ONLY_ONE_VARIANT">>(test1Result.variant);
    assertType<"ONLY_ONE_VARIANT">(test1Result.variant.value);
    expect(test1Result.variant.value).toBeDefined();

    const test2Result = renderComposable(() => useAbby("test2"), AbbyProvider);
    assertType<ComputedRef<(typeof test2Variants)[number]>>(
      test2Result.variant
    );
    assertType<(typeof test2Variants)[number]>(test2Result.variant.value);
    expect(test2Result.variant.value).toBeDefined();
  });

  it("narrows return type when a lookup object is provided", () => {
    const { AbbyProvider, useAbby, getABTestValue } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: {
          variants: ["A", "B", "C"],
        },
      },
    });

    const result = renderComposable(
      () =>
        useAbby("test", {
          A: "Hello",
          B: "Bonjour",
          C: "Hola",
        }),
      AbbyProvider
    );

    expectTypeOf(result.variant).toEqualTypeOf<
      ComputedRef<"Hello" | "Bonjour" | "Hola">
    >();
    expectTypeOf(result.variant.value).toEqualTypeOf<
      "Hello" | "Bonjour" | "Hola"
    >();

    const syncValue = getABTestValue("test", {
      A: 10,
      B: 20,
      C: 30,
    });
    expectTypeOf(syncValue).toEqualTypeOf<10 | 20 | 30>();
  });
});

describe("useFeatureFlag and getVariants types", () => {
  it("returns the correct boolean and parameter types", () => {
    const { AbbyProvider, useFeatureFlag, useFeatureFlags } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["test", "betaBanner"],
    });

    expectTypeOf(useFeatureFlag)
      .parameter(0)
      .toEqualTypeOf<"test" | "betaBanner">();

    const flagResult = renderComposable(
      () => useFeatureFlag("test"),
      AbbyProvider
    );

    expectTypeOf(flagResult).toEqualTypeOf<ComputedRef<boolean>>();
    expectTypeOf(flagResult.value).toEqualTypeOf<boolean>();

    const allFlags = renderComposable(() => useFeatureFlags(), AbbyProvider);
    expectTypeOf(allFlags.value).toEqualTypeOf<
      Array<{
        name: "test" | "betaBanner";
        value: boolean;
      }>
    >();
  });

  it("narrows getVariants tuple types", () => {
    const { getVariants } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "test",
      tests: {
        test: {
          variants: ["ONLY_ONE_VARIANT"],
        },
      },
      flags: ["test"],
      settings: {
        flags: {
          devOverrides: {
            test: true,
          },
        },
      },
    });

    expectTypeOf(getVariants("test")).toEqualTypeOf<
      readonly ["ONLY_ONE_VARIANT"]
    >();
  });
});

describe("useRemoteConfig types", () => {
  it("maps String, Number, and JSON remote config types accurately", () => {
    const {
      AbbyProvider,
      useRemoteConfig,
      getRemoteConfig,
      useRemoteConfigVariables,
    } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: {
        stringRc: "String",
        numberRc: "Number",
        jsonRc: "JSON",
      },
    });

    expectTypeOf(useRemoteConfig)
      .parameter(0)
      .toEqualTypeOf<"stringRc" | "numberRc" | "jsonRc">();

    const stringRcResult = renderComposable(
      () => useRemoteConfig("stringRc"),
      AbbyProvider
    );
    const numberRcResult = renderComposable(
      () => useRemoteConfig("numberRc"),
      AbbyProvider
    );
    const jsonRcResult = renderComposable(
      () => useRemoteConfig("jsonRc"),
      AbbyProvider
    );

    expectTypeOf(stringRcResult.value).toEqualTypeOf<string>();
    expectTypeOf(numberRcResult.value).toEqualTypeOf<number>();
    expectTypeOf(jsonRcResult.value).toEqualTypeOf<Record<string, unknown>>();

    expectTypeOf(getRemoteConfig("stringRc")).toEqualTypeOf<string>();
    expectTypeOf(getRemoteConfig("numberRc")).toEqualTypeOf<number>();
    expectTypeOf(getRemoteConfig("jsonRc")).toEqualTypeOf<
      Record<string, unknown>
    >();

    const allVars = renderComposable(
      () => useRemoteConfigVariables(),
      AbbyProvider
    );
    expectTypeOf(allVars.value).toEqualTypeOf<
      Array<{
        name: "stringRc" | "numberRc" | "jsonRc";
        value: string | number | Record<string, unknown>;
      }>
    >();
  });
});
