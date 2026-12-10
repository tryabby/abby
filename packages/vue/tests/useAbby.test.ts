import { AbbyEventType, HttpService } from "@tryabby/core";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";

const OLD_ENV = process.env;

beforeEach(() => {
  // `document.cookie = ""` does NOT delete cookies in jsdom; expire each
  // cookie explicitly, otherwise A/B cookies from the previous test leak
  // into the next test's `init()` via `setLocalOverrides()`.
  document.cookie.split(";").forEach((cookie) => {
    const name = cookie.split("=")[0]?.trim();
    if (name) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  });
  vi.resetModules(); // Most important - it clears the cache
  vi.clearAllMocks(); // clear spy call history between tests
  process.env = { ...OLD_ENV }; // Make a copy
});

afterAll(() => {
  process.env = OLD_ENV; // Restore old environment
});

/**
 * Mounts a component that calls `setupFn` (usually a composable) inside
 * an <AbbyProvider>, and returns the composable's return value.
 */
function mountComposable<T>(
  abbyOptions: Parameters<typeof createAbby>[0],
  setupFn: (api: ReturnType<typeof createAbby>) => T
) {
  const api = createAbby(abbyOptions);
  let captured!: T;
  const TestComp = defineComponent({
    setup() {
      captured = setupFn(api);
      return () => h("div");
    },
  });
  const wrapper = mount(api.AbbyProvider, {
    slots: { default: () => h(TestComp) },
  });
  return {
    wrapper,
    api,
    get captured() {
      return captured;
    },
  };
}

describe("useAbby", () => {
  it("returns the correct amount of options", async () => {
    const spy = vi.spyOn(TestStorageService, "set");

    const { captured } = mountComposable(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        tests: {
          test: { variants: ["OldFooter", "NewFooter"] },
          test2: {
            variants: ["SimonsText", "MatthiasText", "TomsText", "TimsText"],
          },
        },
      },
      (api) => api.useAbby("test")
    );

    await flushPromises();
    expect(spy).toHaveBeenCalled();
    expect(captured.variant.value).toBeDefined();
  });

  it("should use the persistedValue", async () => {
    const persistedValue = "SimonsText";
    const variants = ["SimonsText", "MatthiasText", "TomsText", "TimsText"];

    const getSpy = vi.spyOn(TestStorageService, "get");
    const setSpy = vi.spyOn(TestStorageService, "set");

    getSpy.mockReturnValue(persistedValue);

    const { captured } = mountComposable(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        tests: {
          test: { variants },
        },
      },
      (api) => api.useAbby("test")
    );

    await flushPromises();
    await nextTick();

    // the stored value should not be overwritten
    expect(setSpy).not.toHaveBeenCalled();

    // value set in localstorage
    expect(captured.variant.value).toEqual(persistedValue);
    expect(getSpy).toHaveBeenCalled();
  });

  it("looks up the selected variant in the lookup object", async () => {
    const persistedValue = "SimonsText";
    const variants = [
      "SimonsText",
      "MatthiasText",
      "TomsText",
      "TimsText",
    ] as const;

    const getSpy = vi.spyOn(TestStorageService, "get");
    getSpy.mockReturnValue(persistedValue);

    const { captured } = mountComposable(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        tests: {
          test: { variants },
        },
      },
      (api) =>
        api.useAbby("test", {
          SimonsText: "a",
          MatthiasText: "b",
          TomsText: "c",
          TimsText: "d",
        })
    );

    await flushPromises();
    await nextTick();

    // value set in localstorage
    expect(captured.variant.value).toEqual("a");
  });

  it("should ping the current info on mount", async () => {
    const spy = vi.spyOn(HttpService, "sendData");

    mountComposable(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        tests: {
          test: { variants: ["A", "B", "C"] },
        },
      },
      (api) => api.useAbby("test")
    );

    await flushPromises();
    await nextTick();

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ type: AbbyEventType.PING })
    );
  });

  it("should notify the server with onAct", async () => {
    const spy = vi.spyOn(HttpService, "sendData");

    const { captured } = mountComposable(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        tests: {
          test: { variants: ["A", "B", "C"] },
        },
      },
      (api) => api.useAbby("test")
    );

    await flushPromises();
    await nextTick();

    captured.onAct();

    // first call is the PING tested above
    expect(spy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ type: AbbyEventType.ACT })
    );
  });

  it("should return the correct feature flags", async () => {
    const { captured: flag1 } = mountComposable(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        flags: ["flag1", "flag2"],
      },
      (api) => api.useFeatureFlag("flag1")
    );

    // wait for the flag to be fetched
    await vi.waitFor(() => expect(flag1.value).toEqual(true));

    const { captured: flag2 } = mountComposable(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        flags: ["flag1", "flag2"],
      },
      (api) => api.useFeatureFlag("flag2")
    );

    await vi.waitFor(() => expect(flag2.value).toEqual(false));
  });

  it("should respect the default values for feature flags", async () => {
    const { captured: flag1 } = mountComposable(
      {
        environments: [],
        projectId: "123",
        flags: ["flag1", "flag2"],
        currentEnvironment: "a",
      },
      (api) => api.useFeatureFlag("flag1")
    );

    expect(flag1.value).toEqual(false);

    // wait for the flag to be fetched
    await vi.waitFor(() => expect(flag1.value).toEqual(false));
  });

  it("uses the devOverrides", async () => {
    process.env.NODE_ENV = "development";

    const { captured: flag1 } = mountComposable(
      {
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
      },
      (api) => api.useFeatureFlag("flag1")
    );

    expect(flag1.value).toEqual(false);

    // will stay false and won't be overwritten by a fetch
    await vi.waitFor(() => expect(flag1.value).toEqual(false));

    const { captured: flag2 } = mountComposable(
      {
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
      },
      (api) => api.useFeatureFlag("flag2")
    );

    expect(flag2.value).toEqual(true);

    // will stay true and won't be overwritten by a fetch
    await vi.waitFor(() => expect(flag2.value).toEqual(true));
  });

  it("gets the stored feature flag value using a function properly", async () => {
    const { api } = mountComposable(
      {
        environments: [],
        projectId: "123",
        flags: ["flag1", "flag2"],
        currentEnvironment: "a",
      },
      (api) => api.useFeatureFlag("flag1")
    );

    // await server fetch
    await vi.waitFor(() =>
      expect(api.getFeatureFlagValue("flag1")).toEqual(true)
    );
    expect(api.getFeatureFlagValue("flag2")).toEqual(false);
  });

  it("returns the correct possible variant values", () => {
    const { api } = mountComposable(
      {
        environments: [],
        projectId: "123",
        currentEnvironment: "a",
        tests: {
          test: {
            variants: ["A", "B", "C"],
          },
        },
      },
      (api) => api.useAbby("test")
    );
    expect(api.getVariants("test")).toEqual(["A", "B", "C"]);
  });

  it("uses the lookup object when retrieving a variant", () => {
    const { api } = mountComposable(
      {
        environments: [],
        projectId: "123",
        currentEnvironment: "a",
        tests: {
          test: {
            variants: ["A", "B", "C"],
          },
        },
      },
      (api) => api.useAbby("test")
    );

    const activeVariant = api.getABTestValue("test");
    const lookupObject = {
      A: 1,
      B: 2,
      C: 3,
    };

    expect(api.getABTestValue("test", lookupObject)).toEqual(
      lookupObject[activeVariant]
    );
  });

  it("produces proper types with a lookup object", () => {
    const { api } = mountComposable(
      {
        environments: [],
        projectId: "123",
        currentEnvironment: "a",
        tests: {
          test: {
            variants: ["A", "B", "C"],
          },
        },
      },
      (api) => api.useAbby("test")
    );

    const activeVariant = api.getABTestValue("test", {
      A: "Hello",
      B: "Bonjour",
      C: "Hola",
    });

    expectTypeOf(activeVariant).toEqualTypeOf<"Hello" | "Bonjour" | "Hola">();
  });

  it("produces proper types with a lookup object in the composable", async () => {
    const { captured } = mountComposable(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        tests: {
          test: {
            variants: ["A", "B", "C"],
          },
        },
      },
      (api) =>
        api.useAbby("test", {
          A: "Hello",
          B: "Bonjour",
          C: "Hola",
        })
    );

    await flushPromises();

    expectTypeOf(captured.variant.value).toEqualTypeOf<
      "Hello" | "Bonjour" | "Hola"
    >();
  });

  it("returns correct remoteConfigValue", async () => {
    const { captured } = mountComposable(
      {
        environments: [],
        projectId: "123",
        remoteConfig: {
          remoteConfig1: "String",
        },
        currentEnvironment: "a",
      },
      (api) => api.useRemoteConfig("remoteConfig1")
    );

    // await server fetch
    await vi.waitFor(() => expect(captured.value).toEqual("FooBar"));
  });

  it("uses defaultValues when remoteConfig is not set", async () => {
    const { captured } = mountComposable(
      {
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
      },
      (api) => api.useRemoteConfig("unsetRemoteConfig")
    );

    // await server fetch
    await vi.waitFor(() => expect(captured.value).toEqual("defaultValue"));
  });

  it("uses devOverride for remoteConfig", async () => {
    // devOverrides are only applied in development mode
    process.env.NODE_ENV = "development";

    const { captured } = mountComposable(
      {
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
      },
      (api) => api.useRemoteConfig("remoteConfig1")
    );

    // await server fetch
    await vi.waitFor(() => expect(captured.value).toEqual("overwrittenValue"));
  });
});

it("has the correct types", async () => {
  const { captured } = mountComposable(
    {
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["OldFooter", "NewFooter"] },
        test2: {
          variants: ["SimonsText", "MatthiasText", "TomsText", "TimsText"],
        },
      },
      flags: ["flag1"],
    },
    (api) => api.useAbby("test")
  );

  await flushPromises();

  expectTypeOf(captured.variant.value).toEqualTypeOf<
    "OldFooter" | "NewFooter"
  >();
});

describe("useFeatureFlags()", () => {
  it("returns the correct list of feature flags", async () => {
    const { captured } = mountComposable(
      {
        environments: [],
        currentEnvironment: "test",
        projectId: "123",
        tests: {
          test: { variants: ["OldFooter", "NewFooter"] },
          test2: {
            variants: ["SimonsText", "MatthiasText", "TomsText", "TimsText"],
          },
        },
        flags: ["flag1"],
      },
      (api) => api.useFeatureFlags()
    );

    expectTypeOf(captured.value).toEqualTypeOf<
      Array<{
        name: "flag1";
        value: boolean;
      }>
    >();

    expect(captured.value).toHaveLength(1);
    // wait for the fetch + render to go through
    await vi.waitFor(() =>
      expect(captured.value.at(0)).toEqual({
        name: "flag1",
        value: true,
      })
    );
  });
});

describe("useRemoteConfigVariables()", () => {
  it("returns the correct list of remote config variables", async () => {
    const { captured } = mountComposable(
      {
        environments: [],
        currentEnvironment: "test",
        projectId: "123",
        remoteConfig: {
          remoteConfig1: "String",
        },
      },
      (api) => api.useRemoteConfigVariables()
    );

    expectTypeOf(captured.value).toEqualTypeOf<
      Array<{
        name: "remoteConfig1";
        value: string;
      }>
    >();

    expect(captured.value).toHaveLength(1);
    // wait for the fetch + render to go through

    expect(captured.value.at(0)).toEqual({
      name: "remoteConfig1",
      value: expect.any(String),
    });
  });
});

describe("AbbyPlugin", () => {
  it("provides the context without an <AbbyProvider>", async () => {
    const api = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    let captured: ReturnType<typeof api.useAbby> | undefined;
    const TestComp = defineComponent({
      setup() {
        captured = api.useAbby("test");
        return () => h("div");
      },
    });

    mount(TestComp, {
      global: {
        plugins: [api.AbbyPlugin],
      },
    });

    await flushPromises();
    await nextTick();

    expect(captured).toBeDefined();
    expect(captured!.variant.value).toBeDefined();
  });

  it("throws when used outside a provider or plugin", () => {
    const api = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B"] },
      },
    });

    const TestComp = defineComponent({
      setup() {
        api.useAbby("test");
        return () => h("div");
      },
    });

    expect(() => mount(TestComp)).toThrow(/AbbyProvider|AbbyPlugin/);
  });
});
