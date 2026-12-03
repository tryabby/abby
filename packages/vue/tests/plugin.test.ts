import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";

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

describe("data initialization", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("does not assign a variant before the server weights are known", async () => {
    // a fresh browser: nothing is stored yet
    const setSpy = vi
      .spyOn(TestStorageService, "set")
      .mockImplementation(() => {});
    vi.spyOn(TestStorageService, "get").mockReturnValue(null);

    const abby = createAbby({
      ...config,
      // the mocked API sends [1, 0] as weights for test2
      tests: { test2: { variants: ["A", "B"] as const } },
    });

    // creating the factory must not draw and persist a variant yet
    expect(setSpy).not.toHaveBeenCalled();

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test2");
        return () => h("div", variant.value);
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

    // the variant is drawn from the server weights, not from the local config
    expect(wrapper.text()).toEqual("A");
    expect(setSpy).toHaveBeenCalledWith("123", "test2", "A", expect.anything());
  });
});

describe("scopes", () => {
  it("keeps the data of two apps apart", async () => {
    const abby = createAbby(config);

    const makeApp = (flagValue: boolean) => {
      const Component = defineComponent({
        setup() {
          const flag = abby.useFeatureFlag("flag1");
          return () => h("span", String(flag.value));
        },
      });

      return mount(Component, {
        global: {
          plugins: [
            {
              install: (app) =>
                abby.AbbyPlugin.install(app, {
                  initialData: {
                    flags: [{ name: "flag1", value: flagValue }],
                    tests: [],
                    remoteConfig: [],
                  },
                }),
            },
          ],
        },
      });
    };

    const first = makeApp(true);
    const second = makeApp(false);

    await flushPromises();

    expect(first.text()).toEqual("true");
    expect(second.text()).toEqual("false");

    first.unmount();
    second.unmount();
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
