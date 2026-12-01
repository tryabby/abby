import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";

const config = {
  environments: [""],
  currentEnvironment: "",
  projectId: "123",
  tests: {
    test: { variants: ["A", "B"] as const },
  },
  flags: ["flag1"],
};

describe("AbbyPlugin", () => {
  it("provides the context for all components", async () => {
    const abby = createAbby(config);

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        const flag = abby.useFeatureFlag("flag1");
        return () => h("div", `${variant.value}-${flag.value}`);
      },
    });

    const wrapper = mount(Component, {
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

    // variant is A or B and the flag was fetched from the mocked API
    expect(["A-true", "B-true"]).toContain(wrapper.text());
  });

  it("throws a helpful error when the plugin is missing", () => {
    const abby = createAbby(config);

    // Vue swallows errors which are thrown inside of a setup function,
    // so we check the context resolution directly
    expect(() => abby.useAbby("test")).toThrowError(/Abby is not installed/i);
  });

  it("throws a helpful error when a component is mounted without the plugin", () => {
    const abby = createAbby(config);

    const Component = defineComponent({
      setup() {
        abby.useAbby("test");
        return () => h("div", "never rendered");
      },
    });

    expect(() => mount(Component)).toThrowError(/Abby is not installed/i);
  });
});

describe("AbbyProvider", () => {
  it("can be used to scope the context", async () => {
    const abby = createAbby(config);

    const Child = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        return () => h("span", variant.value);
      },
    });

    const wrapper = mount(abby.AbbyProvider, {
      slots: {
        default: () => h(Child),
      },
    });

    await flushPromises();
    await nextTick();
    await nextTick();

    expect(["A", "B"]).toContain(wrapper.text());
  });

  it("uses initialData instead of fetching", async () => {
    const abby = createAbby(config);

    const Child = defineComponent({
      setup() {
        const flag = abby.useFeatureFlag("flag1");
        return () => h("span", String(flag.value));
      },
    });

    const wrapper = mount(abby.AbbyProvider, {
      props: {
        initialData: {
          flags: [{ name: "flag1", value: true }],
          tests: [],
          remoteConfig: [],
        },
      },
      slots: {
        default: () => h(Child),
      },
    });

    await flushPromises();

    expect(wrapper.text()).toEqual("true");
  });
});

describe("provideAbby", () => {
  it("provides the context from within a setup function", async () => {
    const abby = createAbby(config);

    const Child = defineComponent({
      setup() {
        const flag = abby.useFeatureFlag("flag1");
        return () => h("span", String(flag.value));
      },
    });

    const Parent = defineComponent({
      setup(_, { slots }) {
        abby.provideAbby();
        return () => h("div", slots.default?.());
      },
    });

    const wrapper = mount(Parent, {
      slots: { default: () => h(Child) },
    });

    await flushPromises();
    await nextTick();

    expect(wrapper.text()).toMatch(/true|false/);
  });
});
