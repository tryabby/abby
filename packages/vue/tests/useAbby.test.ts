import { AbbyEventType, HttpService } from "@tryabby/core";
import type { DevtoolsFactory } from "@tryabby/devtools";
import { renderToString } from "@vue/server-renderer";
import { mount } from "@vue/test-utils";
import {
  type Component,
  createSSRApp,
  defineComponent,
  h,
  nextTick,
} from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";

const OLD_ENV = process.env;

beforeEach(() => {
  document.cookie = "";
  vi.restoreAllMocks();
  vi.resetModules();
  process.env = { ...OLD_ENV };
});

afterAll(() => {
  process.env = OLD_ENV;
});

function mountWithProvider<T>(
  composable: () => T,
  Provider: Component,
  providerProps?: Record<string, unknown>
) {
  let captured!: T;
  const Child = defineComponent({
    setup() {
      captured = composable();
      return () => h("div", { "data-testid": "abby-child" });
    },
  });

  const wrapper = mount(Provider, {
    props: providerProps,
    slots: {
      default: () => h(Child),
    },
  });

  return {
    get result() {
      return captured;
    },
    wrapper,
  };
}

describe("useAbby", () => {
  it("selects and persists a variant on mount", () => {
    const spy = vi.spyOn(TestStorageService, "set");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["OldFooter", "NewFooter"] },
        test2: {
          variants: ["SimonsText", "MatthiasText", "TomsText", "TimsText"],
        },
      },
    });

    const { result } = mountWithProvider(() => useAbby("test"), AbbyProvider);

    expect(spy).toHaveBeenCalled();
    expect(["OldFooter", "NewFooter"]).toContain(result.variant.value);
  });

  it("uses the persisted cookie value without overwriting it", () => {
    const persistedValue = "SimonsText";
    const variants = ["SimonsText", "MatthiasText", "TomsText", "TimsText"];

    const getSpy = vi.spyOn(TestStorageService, "get");
    const setSpy = vi.spyOn(TestStorageService, "set");
    getSpy.mockReturnValue(persistedValue);

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants },
      },
    });

    const { result } = mountWithProvider(() => useAbby("test"), AbbyProvider);

    expect(setSpy).not.toHaveBeenCalled();
    expect(result.variant.value).toEqual(persistedValue);
  });

  it("looks up the selected variant in the lookup object", () => {
    const persistedValue = "SimonsText";
    const variants = [
      "SimonsText",
      "MatthiasText",
      "TomsText",
      "TimsText",
    ] as const;

    vi.spyOn(TestStorageService, "get").mockReturnValue(persistedValue);

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants },
      },
    });

    const { result } = mountWithProvider(
      () =>
        useAbby("test", {
          SimonsText: "a",
          MatthiasText: "b",
          TomsText: "c",
          TimsText: "d",
        }),
      AbbyProvider
    );

    expect(result.variant.value).toEqual("a");
  });

  it("pings the server on mount and sends ACT when onAct is called", () => {
    const spy = vi
      .spyOn(HttpService, "sendData")
      .mockResolvedValue(undefined as any);

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
    });

    const { result } = mountWithProvider(() => useAbby("test"), AbbyProvider);

    expect(spy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ type: AbbyEventType.PING })
    );

    result.onAct();

    expect(spy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ type: AbbyEventType.ACT })
    );
  });

  it("reactively updates rendered DOM when local variant override changes", async () => {
    process.env.NODE_ENV = "development";
    vi.spyOn(TestStorageService, "get").mockReturnValue("A");

    const { AbbyProvider, useAbby, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    const Banner = defineComponent({
      setup() {
        const { variant } = useAbby("test");
        return () => h("span", { id: "banner" }, variant.value);
      },
    });

    const wrapper = mount(AbbyProvider, {
      slots: {
        default: () => h(Banner),
      },
    });
    await nextTick();

    expect(wrapper.find("#banner").text()).toBe("A");

    __abby__.updateLocalVariant("test", "B");
    await nextTick();

    expect(wrapper.find("#banner").text()).toBe("B");
  });

  it("throws a descriptive error when used outside AbbyProvider or abbyPlugin", () => {
    const { useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    const Orphan = defineComponent({
      setup() {
        useAbby("test");
        return () => null;
      },
    });

    expect(() => mount(Orphan)).toThrow(/AbbyProvider/);
  });
});

describe("useFeatureFlag and useFeatureFlags", () => {
  it("fetches and reactively updates feature flags from the server", async () => {
    const { AbbyProvider, useFeatureFlag, useFeatureFlags } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const { result: flag1 } = mountWithProvider(
      () => useFeatureFlag("flag1"),
      AbbyProvider
    );
    await vi.waitFor(() => expect(flag1.value).toBe(true));

    const { result: flag2 } = mountWithProvider(
      () => useFeatureFlag("flag2"),
      AbbyProvider
    );
    expect(flag2.value).toBe(false);
    await vi.waitFor(() => expect(flag2.value).toBe(false));

    const { result: allFlags } = mountWithProvider(
      () => useFeatureFlags(),
      AbbyProvider
    );
    await vi.waitFor(() =>
      expect(allFlags.value).toContainEqual({
        name: "flag1",
        value: true,
      })
    );
  });

  it("respects default false values before fetch completes", () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1", "flag2"],
      currentEnvironment: "a",
    });

    const { result: flag1 } = mountWithProvider(
      () => useFeatureFlag("flag1"),
      AbbyProvider
    );
    expect(flag1.value).toBe(false);
  });

  it("uses devOverrides in development mode and exposes getFeatureFlagValue", async () => {
    process.env.NODE_ENV = "development";
    const { AbbyProvider, useFeatureFlag, getFeatureFlagValue } = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1", "flag2"],
      currentEnvironment: "a",
      settings: {
        flags: {
          devOverrides: {
            flag1: false,
            flag2: true,
          },
        },
      },
    });

    const { result: flag1 } = mountWithProvider(
      () => useFeatureFlag("flag1"),
      AbbyProvider
    );
    const { result: flag2 } = mountWithProvider(
      () => useFeatureFlag("flag2"),
      AbbyProvider
    );

    expect(flag1.value).toBe(false);
    expect(flag2.value).toBe(true);
    expect(getFeatureFlagValue("flag1")).toBe(false);
    expect(getFeatureFlagValue("flag2")).toBe(true);
  });
});

describe("useRemoteConfig and useRemoteConfigVariables", () => {
  it("fetches and reactively updates remoteConfig values", async () => {
    const { AbbyProvider, useRemoteConfig, useRemoteConfigVariables } =
      createAbby({
        environments: [],
        projectId: "123",
        remoteConfig: {
          remoteConfig1: "String",
        },
        currentEnvironment: "a",
      });

    const { result: rc } = mountWithProvider(
      () => useRemoteConfig("remoteConfig1"),
      AbbyProvider
    );
    await vi.waitFor(() => expect(rc.value).toEqual("FooBar"));

    const { result: allVars } = mountWithProvider(
      () => useRemoteConfigVariables(),
      AbbyProvider
    );
    await vi.waitFor(() =>
      expect(allVars.value).toEqual([
        {
          name: "remoteConfig1",
          value: "FooBar",
        },
      ])
    );
  });

  it("uses defaultValues when remoteConfig key is unset on server", async () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: [],
      projectId: "123",
      remoteConfig: {
        unsetRemoteConfig: "String",
      },
      settings: {
        remoteConfig: {
          defaultValues: {
            String: "defaultValue",
          },
        },
      },
      currentEnvironment: "a",
    });

    const { result: rc } = mountWithProvider(
      () => useRemoteConfig("unsetRemoteConfig"),
      AbbyProvider
    );
    expect(rc.value).toEqual("defaultValue");
  });

  it("uses devOverrides for remoteConfig in development mode", () => {
    process.env.NODE_ENV = "development";
    const { AbbyProvider, useRemoteConfig, getRemoteConfig } = createAbby({
      environments: [],
      projectId: "123",
      remoteConfig: {
        remoteConfig1: "String",
      },
      settings: {
        remoteConfig: {
          devOverrides: {
            remoteConfig1: "overwrittenValue",
          },
        },
      },
      currentEnvironment: "a",
    });

    const { result: rc } = mountWithProvider(
      () => useRemoteConfig("remoteConfig1"),
      AbbyProvider
    );
    expect(rc.value).toEqual("overwrittenValue");
    expect(getRemoteConfig("remoteConfig1")).toEqual("overwrittenValue");
  });
});

describe("helpers, plugin, SSR, and devtools", () => {
  it("supports getVariants, getABTestValue, and getABResetFunction", () => {
    const removeSpy = vi.spyOn(TestStorageService, "remove");
    const { getVariants, getABTestValue, getABResetFunction } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: {
        test: {
          variants: ["A", "B", "C"],
        },
      },
    });

    expect(getVariants("test")).toEqual(["A", "B", "C"]);

    const activeVariant = getABTestValue("test");
    const lookupObject = { A: 1, B: 2, C: 3 };
    expect(getABTestValue("test", lookupObject)).toEqual(
      lookupObject[activeVariant]
    );

    const reset = getABResetFunction("test");
    reset();
    expect(removeSpy).toHaveBeenCalledWith("123", "test");
  });

  it("supports Vue plugin installation via app.use(abbyPlugin) and SSR renderToString", async () => {
    const { abbyPlugin, useAbby, useFeatureFlag } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "ssr-proj",
      tests: {
        hero: { variants: ["Control", "Treatment"] },
      },
      flags: ["newNav"],
    });

    const SsrComponent = defineComponent({
      setup() {
        const { variant } = useAbby("hero");
        const newNav = useFeatureFlag("newNav");
        return () =>
          h("div", `${variant.value || "ssr-empty"}:${String(newNav.value)}`);
      },
    });

    const ssrApp = createSSRApp(SsrComponent);
    ssrApp.use(abbyPlugin, {
      initialData: {
        tests: [{ name: "hero", weights: [1, 0] }],
        flags: [{ name: "newNav", value: true }],
        remoteConfig: [],
      },
    });

    const html = await renderToString(ssrApp);
    expect(html).toContain("ssr-empty:true");
  });

  it("mounts and cleans up withDevtools in development mode", () => {
    process.env.NODE_ENV = "development";
    const destroySpy = vi.fn();
    const createSpy = vi.fn(() => destroySpy);
    const mockFactory = { create: createSpy } as unknown as DevtoolsFactory;

    const { withDevtools } = createAbby({
      environments: ["dev"],
      currentEnvironment: "dev",
      projectId: "123",
    });

    const Devtools = withDevtools(mockFactory, {} as any);
    const wrapper = mount(Devtools);

    expect(createSpy).toHaveBeenCalledTimes(1);
    wrapper.unmount();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });
});
