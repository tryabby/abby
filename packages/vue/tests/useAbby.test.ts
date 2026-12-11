import { AbbyEventType, HttpService } from "@tryabby/core";
import { mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { TestStorageService } from "../src/StorageService";
import { createAbby } from "../src/index";
import { clearCookies, mountHook, mountProvider } from "./helpers";

const OLD_ENV = process.env;

beforeEach(() => {
  clearCookies();
  vi.resetModules(); // Most important - it clears the cache
  process.env = { ...OLD_ENV }; // Make a copy
});

afterAll(() => {
  process.env = OLD_ENV; // Restore old environment
});

describe("useAbby", () => {
  it("returns the correct amount of options", async () => {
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

    const { wrapper, result } = mountHook(AbbyProvider, () => useAbby("test"));

    expect(spy).toHaveBeenCalled();
    expect(result.current.variant.value).toBeDefined();

    wrapper.unmount();
  });

  it("should use the persistedValue", async () => {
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

    const { wrapper, result } = mountHook(AbbyProvider, () => useAbby("test"));

    // the stored value should not be overwritten
    expect(setSpy).not.toHaveBeenCalled();

    // value set in the cookie
    expect(result.current.variant.value).toEqual(persistedValue);

    wrapper.unmount();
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

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants },
      },
    });

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useAbby("test", {
        SimonsText: "a",
        MatthiasText: "b",
        TomsText: "c",
        TimsText: "d",
      })
    );

    expect(result.current.variant.value).toEqual("a");

    wrapper.unmount();
  });

  it("should ping the current info on mount", async () => {
    const spy = vi.spyOn(HttpService, "sendData");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
    });

    const { wrapper } = mountHook(AbbyProvider, () => useAbby("test"));

    await vi.waitFor(() => {
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({ type: AbbyEventType.PING })
      );
    });

    wrapper.unmount();
  });

  it("should notify the server with onAct", async () => {
    const spy = vi.spyOn(HttpService, "sendData");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
    });

    const { wrapper, result } = mountHook(AbbyProvider, () => useAbby("test"));

    // first call is the ping on mount
    await vi.waitFor(() => {
      expect(spy).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ type: AbbyEventType.PING })
      );
    });

    result.current.onAct();

    expect(spy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ type: AbbyEventType.ACT })
    );

    wrapper.unmount();
  });

  it("should return the correct feature flags", async () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const { wrapper, result: flag1 } = mountHook(AbbyProvider, () =>
      useFeatureFlag("flag1")
    );

    // wait for the flag to be fetched
    await vi.waitFor(() => expect(flag1.current.value).toEqual(true));

    const { wrapper: wrapper2, result: flag2 } = mountHook(AbbyProvider, () =>
      useFeatureFlag("flag2")
    );

    expect(flag2.current.value).toEqual(false);

    wrapper.unmount();
    wrapper2.unmount();
  });

  it("should respect the default values for feature flags", async () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1", "flag2"],
      currentEnvironment: "a",
    });

    const { wrapper, result: flag1 } = mountHook(AbbyProvider, () =>
      useFeatureFlag("flag1")
    );

    // before the fetch resolves, the default value (false) is rendered
    expect(flag1.current.value).toEqual(false);

    // after the fetch, the server value is used
    await vi.waitFor(() => expect(flag1.current.value).toEqual(true));

    wrapper.unmount();
  });

  it("uses the configured default value for flags the server did not return", async () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1", "flag3"],
      currentEnvironment: "a",
      settings: {
        flags: {
          defaultValue: true,
        },
      },
    });

    const { wrapper, result: flag3 } = mountHook(AbbyProvider, () =>
      useFeatureFlag("flag3")
    );

    // the constructor seeds configured flags with the default feature flag value
    expect(flag3.current.value).toEqual(false);

    // after the fetch, flag3 is not part of the server response,
    // so the configured default value is used
    await vi.waitFor(() => expect(flag3.current.value).toEqual(true));

    wrapper.unmount();
  });

  it("uses the devOverrides", async () => {
    process.env.NODE_ENV = "development";

    const { AbbyProvider, useFeatureFlag } = createAbby({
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

    const { wrapper, result: flag1 } = mountHook(AbbyProvider, () =>
      useFeatureFlag("flag1")
    );

    expect(flag1.current.value).toEqual(false);

    // will stay false and won't be overwritten by a fetch
    await vi.waitFor(() => expect(flag1.current.value).toEqual(false));

    const { wrapper: wrapper2, result: flag2 } = mountHook(AbbyProvider, () =>
      useFeatureFlag("flag2")
    );

    expect(flag2.current.value).toEqual(true);

    // will stay true and won't be overwritten by a fetch
    await vi.waitFor(() => expect(flag2.current.value).toEqual(true));

    wrapper.unmount();
    wrapper2.unmount();
  });

  it("gets the stored feature flag value using a function properly", async () => {
    const { AbbyProvider, getFeatureFlagValue } = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1", "flag2"],
      currentEnvironment: "a",
    });

    const wrapper = mountProvider(AbbyProvider);

    // await server fetch
    await vi.waitFor(() => expect(getFeatureFlagValue("flag1")).toEqual(true));
    expect(getFeatureFlagValue("flag2")).toEqual(false);

    wrapper.unmount();
  });

  it("returns the correct possible variant values", () => {
    const { getVariants } = createAbby({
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
  });

  it("uses the lookup object when retrieving a variant", () => {
    const { getABTestValue } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: {
        test: {
          variants: ["A", "B", "C"],
        },
      },
    });

    const activeVariant = getABTestValue("test");
    const lookupObject = {
      A: 1,
      B: 2,
      C: 3,
    };

    expect(getABTestValue("test", lookupObject)).toEqual(
      lookupObject[activeVariant]
    );
  });

  it("produces proper types with a lookup objects", () => {
    const { getABTestValue } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: {
        test: {
          variants: ["A", "B", "C"],
        },
      },
    });

    const activeVariant = getABTestValue("test", {
      A: "Hello",
      B: "Bonjour",
      C: "Hola",
    });

    expectTypeOf(activeVariant).toEqualTypeOf<"Hello" | "Bonjour" | "Hola">();
  });

  it("produces proper types with a lookup object in the hook", async () => {
    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: {
          variants: ["A", "B", "C"],
        },
      },
    });

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useAbby("test", {
        A: "Hello",
        B: "Bonjour",
        C: "Hola",
      })
    );

    expectTypeOf(result.current.variant.value).toEqualTypeOf<
      "Hello" | "Bonjour" | "Hola"
    >();

    wrapper.unmount();
  });

  it("returns correct remoteConfigValue", async () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: [],
      projectId: "123",
      remoteConfig: {
        remoteConfig1: "String",
      },
      currentEnvironment: "a",
    });

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useRemoteConfig("remoteConfig1")
    );

    // the type default value for a String variable is rendered before the fetch
    expect(result.current.value).toEqual("");

    // await server fetch
    await vi.waitFor(() => expect(result.current.value).toEqual("FooBar"));

    wrapper.unmount();
  });

  it("uses defaultValues when remoteConfig is not set", async () => {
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

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useRemoteConfig("unsetRemoteConfig")
    );

    // the configured default value is used before and after the fetch
    expect(result.current.value).toEqual("defaultValue");
    await vi.waitFor(() =>
      expect(result.current.value).toEqual("defaultValue")
    );

    wrapper.unmount();
  });

  it("uses devOverride for remoteConfig", async () => {
    process.env.NODE_ENV = "development";

    const { AbbyProvider, useRemoteConfig } = createAbby({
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

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useRemoteConfig("remoteConfig1")
    );

    expect(result.current.value).toEqual("overwrittenValue");

    // stays overridden and won't be overwritten by a fetch
    await vi.waitFor(() =>
      expect(result.current.value).toEqual("overwrittenValue")
    );

    wrapper.unmount();
  });

  it("returns a function that resets the stored variant of a test", () => {
    const removeSpy = vi.spyOn(TestStorageService, "remove");

    const { getABResetFunction } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: {
        test: {
          variants: ["A", "B", "C"],
        },
      },
    });

    getABResetFunction("test")();

    expect(removeSpy).toHaveBeenCalledWith("123", "test");
  });

  it("throws when a composable is used outside of the AbbyProvider", () => {
    const { useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["A", "B", "C"] },
      },
    });

    expect(() =>
      mount(
        defineComponent({
          setup() {
            useAbby("test");
            return () => null;
          },
        })
      )
    ).toThrowError(/AbbyProvider/);
  });

  it("has the correct types", async () => {
    const { AbbyProvider, useAbby, useFeatureFlag } = createAbby({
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
    });

    expectTypeOf(useAbby).parameter(0).toEqualTypeOf<"test" | "test2">();

    const { wrapper, result } = mountHook(AbbyProvider, () => useAbby("test"));

    expectTypeOf(result.current.variant.value).toEqualTypeOf<
      "OldFooter" | "NewFooter"
    >();

    expectTypeOf(useFeatureFlag).parameters.toEqualTypeOf<["flag1"]>();

    const { wrapper: wrapper2, result: ffResult } = mountHook(
      AbbyProvider,
      () => useFeatureFlag("flag1")
    );

    expectTypeOf(ffResult.current.value).toEqualTypeOf<boolean>();

    wrapper.unmount();
    wrapper2.unmount();
  });
});

describe("useFeatureFlags()", () => {
  it("returns the correct list of feature flags", async () => {
    const { AbbyProvider, useFeatureFlags } = createAbby({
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
    });

    expectTypeOf(useFeatureFlags).parameter(0).toEqualTypeOf<undefined>();

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useFeatureFlags()
    );

    expectTypeOf(result.current.value).toEqualTypeOf<
      Array<{
        name: "flag1";
        value: boolean;
      }>
    >();

    // before the fetch resolves, only the configured flag is present
    expect(result.current.value).toHaveLength(1);

    // after the fetch, the first entry holds the server value
    await vi.waitFor(() =>
      expect(result.current.value.at(0)).toEqual({ name: "flag1", value: true })
    );

    wrapper.unmount();
  });
});

describe("useRemoteConfigVariables()", () => {
  it("returns the correct list of remote config variables", async () => {
    const { AbbyProvider, useRemoteConfigVariables } = createAbby({
      environments: [],
      currentEnvironment: "test",
      projectId: "123",
      remoteConfig: {
        remoteConfig1: "String",
      },
    });

    expectTypeOf(useRemoteConfigVariables)
      .parameter(0)
      .toEqualTypeOf<undefined>();

    const { wrapper, result } = mountHook(AbbyProvider, () =>
      useRemoteConfigVariables()
    );

    expectTypeOf(result.current.value).toEqualTypeOf<
      Array<{
        name: "remoteConfig1";
        value: string;
      }>
    >();

    await vi.waitFor(() =>
      expect(result.current.value).toEqual([
        { name: "remoteConfig1", value: "FooBar" },
      ])
    );

    wrapper.unmount();
  });
});
