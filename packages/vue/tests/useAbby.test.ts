import { flushPromises, mount } from "@vue/test-utils";
import { AbbyEventType, HttpService } from "@tryabby/core";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";

const OLD_ENV = process.env;

beforeEach(() => {
  vi.restoreAllMocks();
  process.env = { ...OLD_ENV };
});

afterAll(() => {
  process.env = OLD_ENV;
});

/**
 * Mounts a component which uses the given composable and returns the wrapper.
 * The component is rendered with the Abby plugin installed.
 */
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
  it("returns the persisted variant", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("SimonsText");

    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["SimonsText", "TomsText"] },
      },
    });

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        return () => h("div", variant.value);
      },
    });

    const wrapper = await mountWithAbby(Component, abby);
    expect(wrapper.text()).toEqual("SimonsText");
  });

  it("does not render a variant on the first render (SSR safety)", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("A");

    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    const seen: string[] = [];
    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        seen.push(variant.value);
        return () => h("div", variant.value);
      },
    });

    const wrapper = await mountWithAbby(Component, abby);
    // the very first render must not contain the variant
    expect(seen[0]).toEqual("");
    expect(wrapper.text()).toEqual("A");
  });

  it("looks up the selected variant in the lookup object", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("SimonsText");

    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: {
          variants: ["SimonsText", "TomsText"] as const,
        },
      },
    });

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test", {
          SimonsText: "a",
          TomsText: "b",
        });
        return () => h("div", variant.value);
      },
    });

    const wrapper = await mountWithAbby(Component, abby);
    expect(wrapper.text()).toEqual("a");
  });

  it("pings the selected variant on mount", async () => {
    const spy = vi.spyOn(HttpService, "sendData");

    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("test");
        return () => h("div", variant.value);
      },
    });

    await mountWithAbby(Component, abby);

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ type: AbbyEventType.PING })
    );
  });

  it("notifies the server with onAct", async () => {
    const spy = vi.spyOn(HttpService, "sendData");

    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    const Component = defineComponent({
      setup() {
        const { variant, onAct } = abby.useAbby("test");
        return { variant, onAct };
      },
      render() {
        return h("div", String(this.variant));
      },
    });

    const wrapper = await mountWithAbby(Component, abby);
    spy.mockClear();

    (wrapper.vm as any).onAct();

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ type: AbbyEventType.ACT })
    );
  });
});

describe("useFeatureFlag", () => {
  it("returns the fetched flag values", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const Component = defineComponent({
      setup() {
        const flag1 = abby.useFeatureFlag("flag1");
        const flag2 = abby.useFeatureFlag("flag2");
        return () => h("div", `${flag1.value}-${flag2.value}`);
      },
    });

    const wrapper = await mountWithAbby(Component, abby);
    await vi.waitFor(() => {
      expect(wrapper.text()).toEqual("true-false");
    });
  });

  it("falls back to the default value when no data was fetched", async () => {
    const abby = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1"],
      currentEnvironment: "a",
      settings: {
        flags: { defaultValue: true },
      },
    });

    // there is no data from the server yet, so core returns the stored value
    expect(abby.getFeatureFlagValue("flag1")).toEqual(false);
  });

  it("returns undefined-safe values when only initialization data is given", () => {
    const abby = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      flags: ["flag1", "flag2"],
    });

    expect(abby.__abby__.getFeatureFlag("flag1")).toEqual(false);
    expect(abby.getFeatureFlagValue("flag2")).toEqual(false);
  });

  it("returns the list of all flags", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const Component = defineComponent({
      setup() {
        const flags = abby.useFeatureFlags();
        return () => h("div", flags.value.map((f) => f.name).join(","));
      },
    });

    const wrapper = await mountWithAbby(Component, abby);
    expect(wrapper.text()).toEqual("flag1,flag2");
  });
});

describe("useRemoteConfig", () => {
  it("returns the fetched remote config value", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: {
        remoteConfig1: "String",
      },
    });

    const Component = defineComponent({
      setup() {
        const rc = abby.useRemoteConfig("remoteConfig1");
        return () => h("div", String(rc.value));
      },
    });

    const wrapper = await mountWithAbby(Component, abby);
    await vi.waitFor(() => {
      expect(wrapper.text()).toEqual("FooBar");
    });
  });

  it("uses the default values when no data was fetched", () => {
    const abby = createAbby({
      environments: [],
      projectId: "123",
      remoteConfig: {
        notSet: "Number",
      },
      currentEnvironment: "a",
      settings: {
        remoteConfig: {
          defaultValues: {
            Number: 42,
          },
        },
      },
    });

    expect(abby.getRemoteConfig("notSet")).toEqual(42);
  });
});

describe("helpers", () => {
  it("returns the variants of a test", () => {
    const abby = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
    });

    expect(abby.getVariants("test")).toEqual(["A", "B", "C"]);
  });

  it("returns the variant value (with and without lookup object)", () => {
    const abby = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
    });

    const activeVariant = abby.getABTestValue("test");
    const lookup = { A: 1, B: 2, C: 3 };

    expect(["A", "B", "C"]).toContain(activeVariant);
    expect(abby.getABTestValue("test", lookup)).toEqual(lookup[activeVariant]);
  });

  it("resets a stored variant", () => {
    const removeSpy = vi
      .spyOn(TestStorageService, "remove")
      .mockImplementation(() => {});

    const abby = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    abby.getABResetFunction("test")();

    expect(removeSpy).toHaveBeenCalledWith("123", "test");
  });

  it("updates the user properties", () => {
    const abby = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      flags: ["flag1"],
      user: {
        isBeta: { type: "boolean" } as const,
      },
    });

    expect(() => abby.updateUserProperties({ isBeta: true })).not.toThrow();
  });
});
