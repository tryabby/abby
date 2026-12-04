import { ABBY_BASE_URL } from "@tryabby/core";
import { flushPromises, mount } from "@vue/test-utils";
import { rest } from "msw";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";
import { server } from "./mocks/server";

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

  it("applies user properties to the scopes installed by the plugin", async () => {
    const abby = createAbby({
      ...config,
      flags: ["flag1"],
      user: { isBeta: { type: "boolean" } as const },
    });

    const betaRuleSet = [
      {
        propertyName: "isBeta",
        propertyType: "boolean" as const,
        operator: "eq" as const,
        value: true,
        thenValue: true,
      },
    ];

    const Component = defineComponent({
      setup() {
        const flag = abby.useFeatureFlag("flag1");
        return () => h("span", String(flag.value));
      },
    });

    const wrapper = mount(Component, {
      global: {
        plugins: [
          {
            install: (app) =>
              abby.AbbyPlugin.install(app, {
                initialData: {
                  flags: [
                    { name: "flag1", value: false, ruleSet: betaRuleSet },
                  ],
                  tests: [],
                  remoteConfig: [],
                },
              }),
          },
        ],
      },
    });

    await flushPromises();
    expect(wrapper.text()).toEqual("false");

    abby.updateUserProperties({ isBeta: true });

    await flushPromises();
    await nextTick();
    await nextTick();

    // the rule lives on the scoped instance, so the update has to reach it
    expect(wrapper.text()).toEqual("true");
    wrapper.unmount();
  });

  it("exposes a scoped user-property updater to components", async () => {
    const abby = createAbby({
      ...config,
      flags: ["flag1"],
      user: { isBeta: { type: "boolean" } as const },
    });

    const betaRuleSet = [
      {
        propertyName: "isBeta",
        propertyType: "boolean" as const,
        operator: "eq" as const,
        value: true,
        thenValue: true,
      },
    ];

    let updateFromComponent: ((user: { isBeta?: boolean }) => void) | null =
      null;

    const Component = defineComponent({
      setup() {
        const flag = abby.useFeatureFlag("flag1");
        updateFromComponent = abby.useUpdateUserProperties();
        return () => h("span", String(flag.value));
      },
    });

    const wrapper = mount(Component, {
      global: {
        plugins: [
          {
            install: (app) =>
              abby.AbbyPlugin.install(app, {
                initialData: {
                  flags: [
                    { name: "flag1", value: false, ruleSet: betaRuleSet },
                  ],
                  tests: [],
                  remoteConfig: [],
                },
              }),
          },
        ],
      },
    });

    await flushPromises();
    expect(wrapper.text()).toEqual("false");

    // the updater comes from the context, so it targets this app's instance
    expect(updateFromComponent).not.toBeNull();
    if (updateFromComponent) {
      (updateFromComponent as (user: { isBeta?: boolean }) => void)({
        isBeta: true,
      });
    }

    await flushPromises();
    await nextTick();
    await nextTick();

    expect(wrapper.text()).toEqual("true");
    wrapper.unmount();
  });
});

describe("data recovery", () => {
  it("does not lock a variant when properties change while loading", async () => {
    // the local config would draw "A" almost always, the server sends [0, 1]
    server.use(
      rest.get(
        `${ABBY_BASE_URL}api/dashboard/:projectId/data`,
        (_req, res, ctx) =>
          res(
            ctx.delay(60),
            ctx.json({
              tests: [{ name: "test", weights: [0, 1] }],
              flags: [],
              remoteConfig: [],
            })
          )
      )
    );
    vi.spyOn(TestStorageService, "get").mockReturnValue(null);
    const setSpy = vi
      .spyOn(TestStorageService, "set")
      .mockImplementation(() => {});

    const abby = createAbby({
      ...config,
      tests: { test: { variants: ["A", "B"] as const } },
      user: { isBeta: { type: "boolean" } as const },
    });

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        return () => h("span", variant.value);
      },
    });

    const wrapper = mount(Component, {
      global: {
        plugins: [{ install: (app) => abby.AbbyPlugin.install(app) }],
      },
    });

    // a user-property update fires a notification while the request is still
    // in flight. Reading the instance data at that moment would assign and
    // persist a variant drawn from the local weights.
    abby.updateUserProperties({ isBeta: true });
    expect(setSpy).not.toHaveBeenCalled();

    await flushPromises();
    await nextTick();
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 120));
    await flushPromises();
    await nextTick();

    // the variant comes from the server weights, not from the local ones
    expect(wrapper.text()).toEqual("B");
    wrapper.unmount();
  });

  it("still selects a variant when the data request fails", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue(null);
    const setSpy = vi
      .spyOn(TestStorageService, "set")
      .mockImplementation(() => {});

    const abby = createAbby({
      ...config,
      tests: { test: { variants: ["A", "B"] as const } },
    });

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        return () => h("span", variant.value);
      },
    });

    const wrapper = mount(Component, {
      global: {
        plugins: [{ install: (app) => abby.AbbyPlugin.install(app) }],
      },
    });

    await flushPromises();
    await nextTick();
    await nextTick();

    // the mocked API answers for "test" with weights [1, 1, 1, 1], so a variant
    // must be there; the fallback path must not leave it empty
    expect(["A", "B"]).toContain(wrapper.text());
    expect(setSpy).toHaveBeenCalled();
    wrapper.unmount();
  });

  it("selects a variant when no data can be fetched at all", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue(null);
    const setSpy = vi
      .spyOn(TestStorageService, "set")
      .mockImplementation(() => {});

    // the API is unreachable: loadProjectData() resolves without data
    server.use(
      rest.get(`${ABBY_BASE_URL}api/dashboard/:projectId/data`, (_req, res) =>
        res.networkError("offline")
      ),
      rest.get(`${ABBY_BASE_URL}api/v2/data/:projectId`, (_req, res) =>
        res.networkError("offline")
      )
    );

    const abby = createAbby({
      ...config,
      tests: { test: { variants: ["A", "B"] as const } },
    });

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        return () => h("span", variant.value);
      },
    });

    const wrapper = mount(Component, {
      global: {
        plugins: [{ install: (app) => abby.AbbyPlugin.install(app) }],
      },
    });

    await flushPromises();
    await nextTick();
    await nextTick();

    // without the fallback the variant would stay "" until the next reload
    expect(["A", "B"]).toContain(wrapper.text());
    expect(setSpy).toHaveBeenCalled();
    wrapper.unmount();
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
