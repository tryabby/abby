import {
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
} from "@tryabby/core";
import { mount } from "@vue/test-utils";
import { createApp, defineComponent, h, nextTick, onMounted, ref } from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";

const OLD_ENV = process.env;

function clearCookies() {
  for (const cookie of document.cookie.split(";")) {
    const eqPos = cookie.indexOf("=");
    const name = (eqPos > -1 ? cookie.slice(0, eqPos) : cookie).trim();
    if (name) {
      document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
    }
  }
}

function mountComposable<T>(
  AbbyProvider: any,
  useComposable: () => T,
  initialData?: AbbyDataResponse
) {
  let result!: T;
  const Child = defineComponent({
    setup() {
      result = useComposable();
      return () => h("div");
    },
  });

  const wrapper = mount(AbbyProvider, {
    props: initialData ? { initialData } : undefined,
    slots: {
      default: () => h(Child),
    },
  });

  return { result, wrapper };
}

beforeEach(() => {
  clearCookies();
  vi.restoreAllMocks();
  process.env = { ...OLD_ENV };
});

afterAll(() => {
  process.env = OLD_ENV;
});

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

    const { result, wrapper } = mountComposable(AbbyProvider, () =>
      useAbby("test")
    );

    expect(spy).toHaveBeenCalled();
    expect(["OldFooter", "NewFooter"]).toContain(result.variant.value);
    wrapper.unmount();
  });

  it("uses the persisted variant without overwriting storage", () => {
    const persistedValue = "SimonsText";
    const variants = [
      "SimonsText",
      "MatthiasText",
      "TomsText",
      "TimsText",
    ] as const;

    const getSpy = vi
      .spyOn(TestStorageService, "get")
      .mockReturnValue(persistedValue);
    const setSpy = vi.spyOn(TestStorageService, "set");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants },
      },
    });

    const { result, wrapper } = mountComposable(AbbyProvider, () =>
      useAbby("test")
    );

    expect(getSpy).toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(result.variant.value).toEqual(persistedValue);
    wrapper.unmount();
  });

  it("maps the selected variant through a lookup object", () => {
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

    const { result, wrapper } = mountComposable(AbbyProvider, () =>
      useAbby("test", {
        SimonsText: "a",
        MatthiasText: "b",
        TomsText: "c",
        TimsText: "d",
      })
    );

    expect(result.variant.value).toEqual("a");
    wrapper.unmount();
  });

  it("preserves empty-string variants in lookup results, PING, and onAct", async () => {
    const spy = vi.spyOn(HttpService, "sendData").mockResolvedValue(undefined);
    vi.spyOn(TestStorageService, "get").mockReturnValue("");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        banner: { variants: ["", "promo"] as const },
      },
    });

    const { result, wrapper } = mountComposable(AbbyProvider, () =>
      useAbby("banner", {
        "": "empty-label",
        promo: "promo-label",
      })
    );

    expect(result.variant.value).toBe("empty-label");

    await nextTick();
    expect(spy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        type: AbbyEventType.PING,
        data: expect.objectContaining({
          testName: "banner",
          selectedVariant: "",
        }),
      })
    );

    result.onAct();
    expect(spy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        type: AbbyEventType.ACT,
        data: expect.objectContaining({
          testName: "banner",
          selectedVariant: "",
        }),
      })
    );
    wrapper.unmount();
  });

  it("persists and reads back empty-string variants via TestStorageService without coercing to null", () => {
    TestStorageService.set("proj-empty", "banner", "");
    expect(TestStorageService.get("proj-empty", "banner")).toBe("");
    TestStorageService.remove("proj-empty", "banner");
    expect(TestStorageService.get("proj-empty", "banner")).toBeNull();
  });

  it("forwards cookies.expiresInDays options to TestStorageService.set", () => {
    const spy = vi.spyOn(TestStorageService, "set");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      cookies: {
        expiresInDays: 7,
      },
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    const { wrapper } = mountComposable(AbbyProvider, () => useAbby("test"));

    expect(spy).toHaveBeenCalledWith(
      "123",
      "test",
      expect.any(String),
      expect.objectContaining({ expiresInDays: 7 })
    );
    wrapper.unmount();
  });

  it("sends a PING event after mount settles and an ACT event on onAct", async () => {
    const spy = vi.spyOn(HttpService, "sendData").mockResolvedValue(undefined);
    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
    });

    const { result, wrapper } = mountComposable(AbbyProvider, () =>
      useAbby("test")
    );

    await nextTick();

    expect(spy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        type: AbbyEventType.PING,
        data: expect.objectContaining({
          projectId: "123",
          testName: "test",
          selectedVariant: result.variant.value,
        }),
      })
    );

    result.onAct();

    expect(spy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        type: AbbyEventType.ACT,
        data: expect.objectContaining({
          projectId: "123",
          testName: "test",
          selectedVariant: result.variant.value,
        }),
      })
    );
    wrapper.unmount();
  });

  it("batches synchronous variant switches and only sends PING for the settled variant", async () => {
    process.env.NODE_ENV = "development";
    vi.spyOn(TestStorageService, "get").mockReturnValue("A");
    const spy = vi.spyOn(HttpService, "sendData").mockResolvedValue(undefined);

    const { AbbyProvider, useAbby, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
    });

    const { result, wrapper } = mountComposable(AbbyProvider, () =>
      useAbby("test")
    );

    await nextTick();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();

    // A -> B -> A within one synchronous tick should not emit an extra PING
    __abby__.updateLocalVariant("test", "B");
    __abby__.updateLocalVariant("test", "A");
    await nextTick();
    expect(result.variant.value).toBe("A");
    expect(spy).not.toHaveBeenCalled();

    // A -> B -> C within one synchronous tick should only emit PING for C
    __abby__.updateLocalVariant("test", "B");
    __abby__.updateLocalVariant("test", "C");
    await nextTick();
    expect(result.variant.value).toBe("C");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AbbyEventType.PING,
        data: expect.objectContaining({ selectedVariant: "C" }),
      })
    );
    wrapper.unmount();
  });

  it("reactively updates variant when local variant override changes", () => {
    process.env.NODE_ENV = "development";
    vi.spyOn(HttpService, "sendData").mockResolvedValue(undefined);
    const { AbbyProvider, useAbby, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    const { result, wrapper } = mountComposable(AbbyProvider, () =>
      useAbby("test")
    );

    __abby__.updateLocalVariant("test", "B");
    expect(result.variant.value).toEqual("B");

    __abby__.updateLocalVariant("test", "A");
    expect(result.variant.value).toEqual("A");
    wrapper.unmount();
  });

  it("throws a helpful error when used outside AbbyProvider or AbbyPlugin", () => {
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
        return () => h("div");
      },
    });

    expect(() => mount(Orphan)).toThrow(/AbbyProvider/);
  });
});

describe("AbbyPlugin", () => {
  it("provides Abby state via app.use(AbbyPlugin)", async () => {
    vi.spyOn(HttpService, "sendData").mockResolvedValue(undefined);
    const { AbbyPlugin, useAbby, useFeatureFlag, useRemoteConfig } = createAbby(
      {
        environments: ["prod"],
        currentEnvironment: "prod",
        projectId: "123",
        tests: {
          test: { variants: ["A", "B"] },
        },
        flags: ["flag1", "flag2"],
        remoteConfig: {
          remoteConfig1: "String",
        },
      }
    );

    let abbyResult!: ReturnType<
      typeof useAbby<"test", "A" | "B", never, undefined>
    >;
    let flag1!: ReturnType<typeof useFeatureFlag>;
    let rc1!: ReturnType<typeof useRemoteConfig<"remoteConfig1", "String">>;

    const Comp = defineComponent({
      setup() {
        abbyResult = useAbby("test");
        flag1 = useFeatureFlag("flag1");
        rc1 = useRemoteConfig("remoteConfig1");
        return () => h("div");
      },
    });

    const wrapper = mount(Comp, {
      global: {
        plugins: [[AbbyPlugin]],
      },
    });

    expect(["A", "B"]).toContain(abbyResult.variant.value);
    await vi.waitFor(() => {
      expect(flag1.value).toBe(true);
      expect(rc1.value).toBe("FooBar");
    });
    wrapper.unmount();
  });

  it("cleans up subscription on app.unmount even when app.onUnmount is unavailable (Vue 3.3/3.4)", () => {
    const { AbbyPlugin, useFeatureFlag, __abby__ } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["flag1"],
    });

    let flagRef!: ReturnType<typeof useFeatureFlag>;
    const container = document.createElement("div");
    const app = createApp(
      defineComponent({
        setup() {
          flagRef = useFeatureFlag("flag1");
          return () => h("div", String(flagRef.value));
        },
      })
    );

    // Simulate Vue 3.3 / 3.4 where app.onUnmount does not exist
    (app as any).onUnmount = undefined;

    app.use(AbbyPlugin, {
      initialData: {
        tests: [],
        flags: [{ name: "flag1", value: false }],
        remoteConfig: [],
      },
    });
    app.mount(container);

    __abby__.updateFlag("flag1", true);
    expect(flagRef.value).toBe(true);

    app.unmount();

    // After unmount, subscription must be detached so further updates do not mutate stale ref
    __abby__.updateFlag("flag1", false);
    expect(flagRef.value).toBe(true);
  });

  it("does not mutate shared config.tests or live core when installing an unmounted plugin", () => {
    vi.spyOn(HttpService, "sendData").mockResolvedValue(undefined);
    const sharedTests = {
      hero: { variants: ["A", "B"] as const },
    };

    const { AbbyProvider, AbbyPlugin, useAbby, getABTestValue } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      cookies: { disableByDefault: true },
      tests: sharedTests,
    });

    const { result, wrapper } = mountComposable(
      AbbyProvider,
      () => useAbby("hero"),
      {
        tests: [{ name: "hero", weights: [1, 0] }],
        flags: [],
        remoteConfig: [],
      }
    );

    expect(result.variant.value).toBe("A");
    expect(getABTestValue("hero")).toBe("A");

    // Install a second unmounted app with inverted weights [0, 1]
    const unmountedApp = createApp(defineComponent({ render: () => h("div") }));
    unmountedApp.use(AbbyPlugin, {
      initialData: {
        tests: [{ name: "hero", weights: [0, 1] }],
        flags: [],
        remoteConfig: [],
      },
    });

    // Live core selection and original caller config must stay untouched
    expect(getABTestValue("hero")).toBe("A");
    expect(result.variant.value).toBe("A");
    expect(
      (sharedTests.hero as Record<string, unknown>).weights
    ).toBeUndefined();
    expect(
      (sharedTests.hero as Record<string, unknown>).selectedVariant
    ).toBeUndefined();
    wrapper.unmount();
  });
});

describe("AbbyProvider reactive user prop", () => {
  it("reactively updates ruleSet-evaluated flags and remoteConfig when props.user changes on the client", async () => {
    const { AbbyProvider, useFeatureFlag, useRemoteConfig } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["proFlag"],
      remoteConfig: {
        greeting: "String",
      },
      user: {
        plan: { type: "string" },
      },
    });

    const userProp = ref<{ plan: string }>({ plan: "free" });
    let proFlag!: ReturnType<typeof useFeatureFlag>;
    let greeting!: ReturnType<typeof useRemoteConfig<"greeting", "String">>;

    const Child = defineComponent({
      setup() {
        proFlag = useFeatureFlag("proFlag");
        greeting = useRemoteConfig("greeting");
        return () => h("div", `${proFlag.value}|${greeting.value}`);
      },
    });

    const initialData: AbbyDataResponse = {
      tests: [],
      flags: [
        {
          name: "proFlag",
          value: false,
          ruleSet: [
            {
              propertyName: "plan",
              propertyType: "string",
              operator: "eq",
              value: "pro",
              thenValue: true,
            },
          ],
        },
      ],
      remoteConfig: [
        {
          name: "greeting",
          value: "hi-free",
          ruleSet: [
            {
              propertyName: "plan",
              propertyType: "string",
              operator: "eq",
              value: "pro",
              thenValue: "hi-pro",
            },
          ],
        },
      ],
    };

    const Parent = defineComponent({
      setup() {
        return () =>
          h(
            AbbyProvider,
            { initialData, user: userProp.value },
            { default: () => h(Child) }
          );
      },
    });

    const wrapper = mount(Parent);
    expect(proFlag.value).toBe(false);
    expect(greeting.value).toBe("hi-free");

    // Dynamically update :user prop after mount
    userProp.value = { plan: "pro" };
    await nextTick();
    expect(proFlag.value).toBe(true);
    expect(greeting.value).toBe("hi-pro");
    wrapper.unmount();
  });
});

describe("useFeatureFlag & useFeatureFlags", () => {
  it("applies fallbackValues, explicit defaultValue, devOverrides, and respects explicit false from initialData", () => {
    // (a) No initialData + fallbackValues: true -> returns true
    const fbInstance = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["myFlag"],
      settings: {
        flags: {
          fallbackValues: { myFlag: true },
        },
      },
    });
    const { result: fbRes, wrapper: fbWrap } = mountComposable(
      fbInstance.AbbyProvider,
      () => fbInstance.useFeatureFlag("myFlag")
    );
    expect(fbRes.value).toBe(true);
    expect(fbInstance.getFeatureFlagValue("myFlag")).toBe(true);
    fbWrap.unmount();

    // (b) No initialData + no fallbackValues + useFeatureFlag("myFlag", true) -> returns true
    const defaultArgInstance = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["myFlag"],
    });
    const { result: argRes, wrapper: argWrap } = mountComposable(
      defaultArgInstance.AbbyProvider,
      () => defaultArgInstance.useFeatureFlag("myFlag", true)
    );
    expect(argRes.value).toBe(true);
    argWrap.unmount();

    // (c) No initialData + devOverrides in development takes precedence over fallbackValues
    process.env.NODE_ENV = "development";
    const devInstance = createAbby({
      environments: ["dev"],
      currentEnvironment: "dev",
      projectId: "123",
      flags: ["myFlag"],
      settings: {
        flags: {
          fallbackValues: { myFlag: true },
          devOverrides: { myFlag: false },
        },
      },
    });
    const { result: devRes, wrapper: devWrap } = mountComposable(
      devInstance.AbbyProvider,
      () => devInstance.useFeatureFlag("myFlag", true)
    );
    expect(devRes.value).toBe(false);
    devWrap.unmount();

    // (d) Supplied initialData with explicit value: false overrides fallbackValues: true and defaultValue: true
    process.env.NODE_ENV = "production";
    const suppliedInstance = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["myFlag"],
      settings: {
        flags: {
          fallbackValues: { myFlag: true },
        },
      },
    });
    const { result: supRes, wrapper: supWrap } = mountComposable(
      suppliedInstance.AbbyProvider,
      () => suppliedInstance.useFeatureFlag("myFlag", true),
      {
        tests: [],
        flags: [{ name: "myFlag", value: false }],
        remoteConfig: [],
      }
    );
    expect(supRes.value).toBe(false);
    supWrap.unmount();
  });

  it("respects __abby__.updateFlag(name, false) even with fallbackValues: true when omitted or pre-load", () => {
    // Case A: omitted key from initialData + fallbackValues: true
    const omittedInst = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["myFlag"],
      settings: {
        flags: {
          fallbackValues: { myFlag: true },
        },
      },
    });
    const { result: omittedRes, wrapper: omittedWrap } = mountComposable(
      omittedInst.AbbyProvider,
      () => omittedInst.useFeatureFlag("myFlag"),
      { tests: [], flags: [], remoteConfig: [] }
    );
    expect(omittedRes.value).toBe(true);

    omittedInst.__abby__.updateFlag("myFlag", false);
    expect(omittedRes.value).toBe(false);
    expect(omittedInst.getFeatureFlagValue("myFlag")).toBe(false);
    omittedWrap.unmount();

    // Case B: no initialData (pre-load) + fallbackValues: true
    const preLoadInst = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["myFlag"],
      settings: {
        flags: {
          fallbackValues: { myFlag: true },
        },
      },
    });
    const { result: preRes, wrapper: preWrap } = mountComposable(
      preLoadInst.AbbyProvider,
      () => preLoadInst.useFeatureFlag("myFlag")
    );
    expect(preRes.value).toBe(true);

    preLoadInst.__abby__.updateFlag("myFlag", false);
    expect(preRes.value).toBe(false);
    expect(preLoadInst.getFeatureFlagValue("myFlag")).toBe(false);
    preWrap.unmount();
  });
  it("observes synchronous child onMounted updates when initialData is supplied", () => {
    const { AbbyProvider, useFeatureFlag, __abby__ } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["flag1"],
    });

    let flagRef!: ReturnType<typeof useFeatureFlag>;
    const Child = defineComponent({
      setup() {
        flagRef = useFeatureFlag("flag1");
        onMounted(() => {
          __abby__.updateFlag("flag1", true);
        });
        return () => h("div");
      },
    });

    const wrapper = mount(AbbyProvider, {
      props: {
        initialData: {
          tests: [],
          flags: [{ name: "flag1", value: false }],
          remoteConfig: [],
        },
      },
      slots: {
        default: () => h(Child),
      },
    });

    expect(flagRef.value).toBe(true);
    wrapper.unmount();
  });
  it("fetches and reactively updates feature flags from the server", async () => {
    const { AbbyProvider, useFeatureFlag, useFeatureFlags } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const { result, wrapper } = mountComposable(AbbyProvider, () => ({
      flag1: useFeatureFlag("flag1"),
      flag2: useFeatureFlag("flag2"),
      all: useFeatureFlags(),
    }));

    expect(result.flag2.value).toBe(false);
    await vi.waitFor(() => {
      expect(result.flag1.value).toBe(true);
    });
    expect(result.flag2.value).toBe(false);
    expect(result.all.value).toEqual([
      { name: "flag1", value: true },
      { name: "flag2", value: false },
    ]);
    wrapper.unmount();
  });

  it("respects devOverrides in development mode", () => {
    process.env.NODE_ENV = "development";
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: ["a"],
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

    const { result, wrapper } = mountComposable(AbbyProvider, () => ({
      flag1: useFeatureFlag("flag1"),
      flag2: useFeatureFlag("flag2"),
    }));

    expect(result.flag1.value).toBe(false);
    expect(result.flag2.value).toBe(true);
    wrapper.unmount();
  });
});

describe("useRemoteConfig & useRemoteConfigVariables", () => {
  it("fetches typed remote config values from the server", async () => {
    const { AbbyProvider, useRemoteConfig, useRemoteConfigVariables } =
      createAbby({
        environments: ["a"],
        projectId: "123",
        remoteConfig: {
          remoteConfig1: "String",
          countConfig: "Number",
          jsonConfig: "JSON",
        },
        currentEnvironment: "a",
      });

    const { result, wrapper } = mountComposable(AbbyProvider, () => ({
      str: useRemoteConfig("remoteConfig1"),
      num: useRemoteConfig("countConfig"),
      json: useRemoteConfig("jsonConfig"),
      all: useRemoteConfigVariables(),
    }));

    await vi.waitFor(() => {
      expect(result.str.value).toBe("FooBar");
      expect(result.num.value).toBe(42);
      expect(result.json.value).toEqual({ enabled: true });
    });

    expect(result.all.value).toHaveLength(3);
    wrapper.unmount();
  });

  it("uses defaultValues when remoteConfig key is unset", () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: ["a"],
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

    const { result, wrapper } = mountComposable(
      AbbyProvider,
      () => useRemoteConfig("unsetRemoteConfig"),
      {
        tests: [],
        flags: [],
        remoteConfig: [],
      }
    );

    expect(result.value).toBe("defaultValue");
    wrapper.unmount();
  });

  it("uses devOverrides for remoteConfig in development mode", () => {
    process.env.NODE_ENV = "development";
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: ["a"],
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

    const { result, wrapper } = mountComposable(
      AbbyProvider,
      () => useRemoteConfig("remoteConfig1"),
      {
        tests: [],
        flags: [],
        remoteConfig: [],
      }
    );

    expect(result.value).toBe("overwrittenValue");
    wrapper.unmount();
  });

  it("preserves configured type defaults when remoteConfig keys are omitted without explicit defaultValues", async () => {
    const {
      AbbyProvider,
      AbbyPlugin,
      useRemoteConfig,
      getRemoteConfig,
      __abby__,
    } = createAbby({
      environments: ["a"],
      projectId: "123",
      remoteConfig: {
        welcomeText: "String",
        maxRetries: "Number",
        extraMeta: "JSON",
      },
      currentEnvironment: "a",
    });

    const emptyInitialData: AbbyDataResponse = {
      tests: [],
      flags: [],
      remoteConfig: [],
    };

    // 1. AbbyProvider initialization with omitted keys
    const { result: providerRes, wrapper: providerWrapper } = mountComposable(
      AbbyProvider,
      () => ({
        text: useRemoteConfig("welcomeText"),
        retries: useRemoteConfig("maxRetries"),
        meta: useRemoteConfig("extraMeta"),
      }),
      emptyInitialData
    );

    expect(providerRes.text.value).toBe("");
    expect(providerRes.retries.value).toBe(0);
    expect(providerRes.meta.value).toEqual({});

    // 2. Direct getRemoteConfig helper after init omitted keys
    expect(getRemoteConfig("welcomeText")).toBe("");
    expect(getRemoteConfig("maxRetries")).toBe(0);
    expect(getRemoteConfig("extraMeta")).toEqual({});

    // 3. Fetched data omitting these keys (server returns remoteConfig1/countConfig/jsonConfig only)
    await __abby__.loadProjectData();
    expect(providerRes.text.value).toBe("");
    expect(providerRes.retries.value).toBe(0);
    expect(providerRes.meta.value).toEqual({});
    expect(getRemoteConfig("welcomeText")).toBe("");
    providerWrapper.unmount();

    // 4. AbbyPlugin initialization with omitted keys
    let pluginText!: ReturnType<
      typeof useRemoteConfig<"welcomeText", "String">
    >;
    const Comp = defineComponent({
      setup() {
        pluginText = useRemoteConfig("welcomeText");
        return () => h("div");
      },
    });
    const pluginWrapper = mount(Comp, {
      global: {
        plugins: [[AbbyPlugin, { initialData: emptyInitialData }]],
      },
    });
    expect(pluginText.value).toBe("");
    pluginWrapper.unmount();
  });
});

describe("non-reactive helpers", () => {
  it("supports getVariants, getABTestValue, getFeatureFlagValue, getRemoteConfig, and getABResetFunction", () => {
    const removeSpy = vi.spyOn(TestStorageService, "remove");
    const {
      getVariants,
      getABTestValue,
      getFeatureFlagValue,
      getRemoteConfig,
      getABResetFunction,
    } = createAbby({
      environments: ["a"],
      projectId: "123",
      currentEnvironment: "a",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
      flags: ["flag1"],
      remoteConfig: {
        remoteConfig1: "String",
      },
    });

    expect(getVariants("test")).toEqual(["A", "B", "C"]);

    const active = getABTestValue("test");
    const lookup = { A: 1, B: 2, C: 3 } as const;
    expect(getABTestValue("test", lookup)).toEqual(lookup[active]);

    expect(getFeatureFlagValue("flag1")).toBe(false);
    expect(getRemoteConfig("remoteConfig1")).toBe("");

    const reset = getABResetFunction("test");
    reset();
    expect(removeSpy).toHaveBeenCalledWith("123", "test");
  });
});
