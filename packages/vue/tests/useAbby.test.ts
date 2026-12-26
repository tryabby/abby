import { mount } from "@vue/test-utils";
import {
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
} from "@tryabby/core";
import { defineComponent, h } from "vue";
import { TestStorageService } from "../src/StorageService";
import { createAbby } from "../src";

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

  it("sends a PING event on mount and an ACT event on onAct", () => {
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

    let abbyResult!: ReturnType<typeof useAbby<"test", "A" | "B", never, undefined>>;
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
});

describe("useFeatureFlag & useFeatureFlags", () => {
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
