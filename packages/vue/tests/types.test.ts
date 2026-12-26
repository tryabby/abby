import { mount } from "@vue/test-utils";
import type { ComputedRef } from "vue";
import { defineComponent, h } from "vue";
import { assertType, describe, expect, expectTypeOf, it } from "vitest";
import { createAbby } from "../src";

function mountWithProvider<T>(AbbyProvider: any, fn: () => T) {
  let result!: T;
  const Child = defineComponent({
    setup() {
      result = fn();
      return () => h("div");
    },
  });
  const wrapper = mount(AbbyProvider, {
    slots: { default: () => h(Child) },
  });
  return { result, wrapper };
}

describe("TypeScript type inference", () => {
  it("infers strict test names, variants, and lookup return types for useAbby", () => {
    const test2Variants = [
      "SimonsText",
      "MatthiasText",
      "TomsText",
      "TimsText",
    ] as const;

    const { AbbyProvider, useAbby, getABTestValue, getVariants } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["ONLY_ONE_VARIANT"] },
        test2: { variants: test2Variants },
      },
    });

    expectTypeOf(useAbby).parameter(0).toEqualTypeOf<"test" | "test2">();

    const { result: t1, wrapper: w1 } = mountWithProvider(AbbyProvider, () =>
      useAbby("test")
    );
    expectTypeOf(t1.variant).toEqualTypeOf<
      ComputedRef<"ONLY_ONE_VARIANT" | "">
    >();
    assertType<"ONLY_ONE_VARIANT" | "">(t1.variant.value);
    expectTypeOf(t1.onAct).toEqualTypeOf<() => void>();
    expect(t1.variant.value).toBeDefined();
    w1.unmount();

    const { result: t2, wrapper: w2 } = mountWithProvider(AbbyProvider, () =>
      useAbby("test2")
    );
    expectTypeOf(t2.variant).toEqualTypeOf<
      ComputedRef<(typeof test2Variants)[number] | "">
    >();
    w2.unmount();

    const { result: mapped, wrapper: w3 } = mountWithProvider(
      AbbyProvider,
      () =>
        useAbby("test2", {
          SimonsText: "Hello",
          MatthiasText: "Bonjour",
          TomsText: "Hola",
          TimsText: "Hallo",
        })
    );
    expectTypeOf(mapped.variant).toEqualTypeOf<
      ComputedRef<"Hello" | "Bonjour" | "Hola" | "Hallo" | undefined>
    >();
    w3.unmount();

    const directUnmapped = getABTestValue("test");
    expectTypeOf(directUnmapped).toEqualTypeOf<"ONLY_ONE_VARIANT">();

    const directMapped = getABTestValue("test2", {
      SimonsText: 1,
      MatthiasText: 2,
      TomsText: 3,
      TimsText: 4,
    });
    expectTypeOf(directMapped).toEqualTypeOf<1 | 2 | 3 | 4>();

    expectTypeOf(getVariants("test")).toEqualTypeOf<
      readonly ["ONLY_ONE_VARIANT"]
    >();

    // Negative type-check: unknown test name must fail compilation
    // @ts-expect-error non-existent test name
    const _invalidTest = () => useAbby("unknownTest");
    expect(_invalidTest).toBeDefined();
  });

  it("infers strict types for useFeatureFlag and useFeatureFlags", () => {
    const { AbbyProvider, useFeatureFlag, useFeatureFlags } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["darkMode", "betaBanner"],
    });

    expectTypeOf(useFeatureFlag)
      .parameter(0)
      .toEqualTypeOf<"darkMode" | "betaBanner">();

    const { result, wrapper } = mountWithProvider(AbbyProvider, () => ({
      flag: useFeatureFlag("darkMode"),
      all: useFeatureFlags(),
    }));

    expectTypeOf(result.flag).toEqualTypeOf<ComputedRef<boolean>>();
    expectTypeOf(result.all).toEqualTypeOf<
      ComputedRef<Array<{ name: "darkMode" | "betaBanner"; value: boolean }>>
    >();
    wrapper.unmount();

    // @ts-expect-error non-existent flag name
    const _invalidFlag = () => useFeatureFlag("doesNotExist");
    expect(_invalidFlag).toBeDefined();
  });

  it("infers strict types for useRemoteConfig and useRemoteConfigVariables", () => {
    const {
      AbbyProvider,
      useRemoteConfig,
      useRemoteConfigVariables,
      getRemoteConfig,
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

    const { result, wrapper } = mountWithProvider(AbbyProvider, () => ({
      str: useRemoteConfig("stringRc"),
      num: useRemoteConfig("numberRc"),
      json: useRemoteConfig("jsonRc"),
      all: useRemoteConfigVariables(),
    }));

    expectTypeOf(result.str).toEqualTypeOf<ComputedRef<string>>();
    expectTypeOf(result.num).toEqualTypeOf<ComputedRef<number>>();
    expectTypeOf(result.json).toEqualTypeOf<
      ComputedRef<Record<string, unknown>>
    >();
    expectTypeOf(result.all).toEqualTypeOf<
      ComputedRef<
        Array<{
          name: "stringRc" | "numberRc" | "jsonRc";
          value: string | number | Record<string, unknown>;
        }>
      >
    >();
    expectTypeOf(getRemoteConfig("numberRc")).toEqualTypeOf<number>();
    wrapper.unmount();

    // @ts-expect-error non-existent remoteConfig key
    const _invalidRc = () => useRemoteConfig("unknownKey");
    expect(_invalidRc).toBeDefined();
  });
});
