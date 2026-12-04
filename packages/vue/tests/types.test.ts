import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";

async function mountWithAbby(
  component: ReturnType<typeof defineComponent>,
  abby: { AbbyPlugin: { install: (app: any) => void } }
) {
  const wrapper = mount(component, {
    global: {
      plugins: [
        {
          install: (app) => abby.AbbyPlugin.install(app),
        },
      ],
    },
  });
  await flushPromises();
  await nextTick();
  await nextTick();
  return wrapper;
}

describe("useAbby", () => {
  it("returns the correct types", async () => {
    const test2Variants = [
      "SimonsText",
      "MatthiasText",
      "TomsText",
      "TimsText",
    ] as const;

    const abby = createAbby({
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

    const TestComponent = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        assertType<"ONLY_ONE_VARIANT" | "">(variant.value);
        return () => h("div", variant.value);
      },
    });

    const Test2Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test2");
        assertType<(typeof test2Variants)[number] | "">(variant.value);
        return () => h("div", variant.value);
      },
    });

    const wrapper = await mountWithAbby(TestComponent, abby);
    expect(wrapper.text()).toBeDefined();

    const wrapper2 = await mountWithAbby(Test2Component, abby);
    expect(wrapper2.text()).toBeDefined();
  });

  it("has the correct types for the lookup object", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B", "C"] as const },
      },
    });

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test", {
          A: "Hello",
          B: "Bonjour",
          C: "Hola",
        });
        expectTypeOf(variant.value).toEqualTypeOf<
          "Hello" | "Bonjour" | "Hola" | ""
        >();
        return () => h("div", variant.value);
      },
    });

    await mountWithAbby(Component, abby);
  });
});

describe("useFeatureFlag", () => {
  it("returns the correct types", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["test"],
    });

    expectTypeOf(abby.useFeatureFlag).parameter(0).toEqualTypeOf<"test">();

    const Component = defineComponent({
      setup() {
        const flag = abby.useFeatureFlag("test");
        expectTypeOf(flag.value).toEqualTypeOf<boolean>();
        return () => h("div", String(flag.value));
      },
    });

    await mountWithAbby(Component, abby);
  });
});

describe("useRemoteConfig", () => {
  it("uses the correct typings", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: {
        stringRc: "String",
        numberRc: "Number",
        jsonRc: "JSON",
      },
    });

    expectTypeOf(abby.useRemoteConfig)
      .parameter(0)
      .toEqualTypeOf<"stringRc" | "numberRc" | "jsonRc">();

    expectTypeOf(abby.getRemoteConfig("stringRc")).toEqualTypeOf<string>();
    expectTypeOf(abby.getRemoteConfig("numberRc")).toEqualTypeOf<number>();
    expectTypeOf(abby.getRemoteConfig("jsonRc")).toEqualTypeOf<
      Record<string, unknown>
    >();

    const Component = defineComponent({
      setup() {
        const stringRc = abby.useRemoteConfig("stringRc");
        const numberRc = abby.useRemoteConfig("numberRc");
        const jsonRc = abby.useRemoteConfig("jsonRc");

        expectTypeOf(stringRc.value).toEqualTypeOf<string>();
        expectTypeOf(numberRc.value).toEqualTypeOf<number>();
        expectTypeOf(jsonRc.value).toEqualTypeOf<Record<string, unknown>>();

        return () => h("div", String(stringRc.value));
      },
    });

    await mountWithAbby(Component, abby);
  });
});

describe("getVariants", () => {
  it("has the correct types", () => {
    const abby = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "test",
      tests: {
        test: {
          variants: ["ONLY_ONE_VARIANT"],
        },
      },
    });

    expectTypeOf(abby.getVariants("test")).toEqualTypeOf<
      readonly ["ONLY_ONE_VARIANT"]
    >();
  });
});
