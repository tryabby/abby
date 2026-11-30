import { mount } from "@vue/test-utils";
import { assertType, describe, expect, expectTypeOf, it } from "vitest";
import { type ComputedRef, defineComponent, h } from "vue";
import { createAbby } from "../src";

describe("useAbby types", () => {
  it("infers variant union types and lookup return types", () => {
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

    expectTypeOf(getVariants("test")).toEqualTypeOf<
      readonly ["ONLY_ONE_VARIANT"]
    >();

    expectTypeOf(
      getABTestValue("test", { ONLY_ONE_VARIANT: 42 as const })
    ).toEqualTypeOf<42>();

    const Child = defineComponent({
      setup() {
        const test1 = useAbby("test");
        assertType<ComputedRef<"ONLY_ONE_VARIANT" | "">>(test1.variant);
        assertType<() => void>(test1.onAct);

        const test2 = useAbby("test2");
        assertType<ComputedRef<(typeof test2Variants)[number] | "">>(
          test2.variant
        );

        const mapped = useAbby("test", { ONLY_ONE_VARIANT: 42 as const });
        assertType<ComputedRef<42 | undefined>>(mapped.variant);

        const mappedStrings = useAbby("test2", {
          SimonsText: "a",
          MatthiasText: "b",
          TomsText: "c",
          TimsText: "d",
        });
        assertType<ComputedRef<"a" | "b" | "c" | "d" | undefined>>(
          mappedStrings.variant
        );

        return () => h("div");
      },
    });

    const Wrapper = defineComponent({
      setup() {
        return () => h(AbbyProvider, null, { default: () => h(Child) });
      },
    });

    const wrapper = mount(Wrapper);
    expect(wrapper.exists()).toBe(true);
  });
});

describe("useFeatureFlag types", () => {
  it("constrains flag names and returns ComputedRef<boolean>", () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["darkMode", "betaCheckout"],
    });

    expectTypeOf(useFeatureFlag)
      .parameter(0)
      .toEqualTypeOf<"darkMode" | "betaCheckout">();

    const Child = defineComponent({
      setup() {
        const flag = useFeatureFlag("darkMode");
        expectTypeOf(flag).toEqualTypeOf<ComputedRef<boolean>>();
        return () => h("div");
      },
    });

    const Wrapper = defineComponent({
      setup() {
        return () => h(AbbyProvider, null, { default: () => h(Child) });
      },
    });

    const wrapper = mount(Wrapper);
    expect(wrapper.exists()).toBe(true);
  });
});

describe("useRemoteConfig types", () => {
  it("maps String, Number, and JSON config values to their TypeScript types", () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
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

    const Child = defineComponent({
      setup() {
        const s = useRemoteConfig("stringRc");
        const n = useRemoteConfig("numberRc");
        const j = useRemoteConfig("jsonRc");
        expectTypeOf(s).toEqualTypeOf<ComputedRef<string>>();
        expectTypeOf(n).toEqualTypeOf<ComputedRef<number>>();
        expectTypeOf(j).toEqualTypeOf<ComputedRef<Record<string, unknown>>>();
        return () => h("div");
      },
    });

    const Wrapper = defineComponent({
      setup() {
        return () => h(AbbyProvider, null, { default: () => h(Child) });
      },
    });

    const wrapper = mount(Wrapper);
    expect(wrapper.exists()).toBe(true);
  });
});
