import { describe, it, expect, vi, beforeEach } from "vitest";
import { createApp, defineComponent, h, nextTick } from "vue";

const {
  sendDataMock,
  getProjectDataMock,
  initMock,
  loadProjectDataMock,
  subscribeMock,
  updateUserPropertiesMock,
  abbyInstances,
} = vi.hoisted(() => ({
  sendDataMock: vi.fn(),
  getProjectDataMock: vi.fn(),
  initMock: vi.fn(),
  loadProjectDataMock: vi.fn(),
  subscribeMock: vi.fn(),
  updateUserPropertiesMock: vi.fn(),
  abbyInstances: [] as Array<any>,
}));

vi.mock("@tryabby/core", () => {
  class Abby {
    constructor(
      public config: any,
      public testStorage: any,
      public flagStorage: any,
      public remoteConfigStorage: any
    ) {
      abbyInstances.push(this);
    }
    getProjectData = getProjectDataMock;
    setLocalOverrides = vi.fn();
    clearLocalVariant = vi.fn();
    getLocalVariant = vi.fn();
    init = initMock;
    loadProjectData = loadProjectDataMock;
    subscribe = subscribeMock;
    updateUserProperties = updateUserPropertiesMock;
    getFeatureFlag = vi.fn();
    getRemoteConfig = vi.fn();
    getTestVariant = vi.fn();
    getVariants = vi.fn();
  }
  return {
    Abby,
    AbbyEventType: { PING: "PING", ACT: "ACT" },
    HttpService: { sendData: sendDataMock },
    stringifyRemoteConfigValue: (v: any) => JSON.stringify(v),
    getABStorageKey: (projectId: string, key: string) =>
      `__abby__ab__${projectId}_${key}`,
    getFFStorageKey: (projectId: string, key: string) =>
      `__abby__ff__${projectId}_${key}`,
    getRCStorageKey: (projectId: string, key: string) =>
      `__abby__rc__${projectId}_${key}`,
  };
});

import {
  createAbby,
  FlagStorageService,
  RemoteConfigStorageService,
  TestStorageService,
} from "../src";

const baseConfig = {
  projectId: "proj_1",
  apiUrl: "https://www.tryabby.com/",
  currentEnvironment: "production",
  environments: ["development", "production"],
  tests: {
    hero: { variants: ["a", "b"] },
  },
  flags: ["newFeature"],
  remoteConfig: { title: "String" as const },
};

// API-shaped (array) response, as abby.init / initialData expect.
const initialData = {
  tests: [{ name: "hero", weights: [50, 50] }],
  flags: [{ name: "newFeature", value: true }],
  remoteConfig: [{ name: "title", value: "Hello" }],
};

// Local (record) shape returned by abby.init / abby.getProjectData.
const projectData = {
  tests: { hero: { variants: ["a", "b"], selectedVariant: "a" } },
  flags: { newFeature: { value: true } },
  remoteConfig: { title: { value: "Hello" } },
};

function mountWithPlugin(plugin: any, setup: () => any) {
  const app = createApp(
    defineComponent({
      setup,
      render() {
        return h("div");
      },
    })
  );
  app.use(plugin);
  const root = document.createElement("div");
  app.mount(root);
  return { app, root };
}

describe("@tryabby/vue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    abbyInstances.length = 0;
    getProjectDataMock.mockReturnValue(projectData);
    initMock.mockReturnValue(projectData);
    subscribeMock.mockReturnValue(() => {});
    loadProjectDataMock.mockResolvedValue(undefined);
    for (const cookie of document.cookie.split(";")) {
      const name = cookie.split("=")[0]?.trim();
      if (name) {
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
      }
    }
  });

  it("useFeatureFlag returns the flag value from project data", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    let flag: any;

    mountWithPlugin(abby, () => {
      flag = abby.useFeatureFlag("newFeature");
      return () => h("div");
    });

    await nextTick();
    expect(flag.value).toBe(true);
  });

  it("useRemoteConfig returns the typed remote config value", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    let title: any;

    mountWithPlugin(abby, () => {
      title = abby.useRemoteConfig("title");
      return () => h("div");
    });

    await nextTick();
    expect(title.value).toBe("Hello");
  });

  it("passes initialData to abby.init and seeds state from its return value", () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    expect(initMock).toHaveBeenCalledWith(initialData);
    expect(abby.getFeatureFlagValue("newFeature")).toBe(true);
    expect(abby.getABTestValue("hero")).toBe("a");
    expect(abby.getRemoteConfig("title")).toBe("Hello");
  });

  it("useAbby returns the selected variant and sends PING", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    let result: any;

    mountWithPlugin(abby, () => {
      result = abby.useAbby("hero");
      return () => h("div");
    });

    await nextTick();
    expect(result.variant.value).toBe("a");
    expect(sendDataMock).toHaveBeenCalledWith({
      url: baseConfig.apiUrl,
      type: "PING",
      data: {
        projectId: "proj_1",
        selectedVariant: "a",
        testName: "hero",
      },
    });
  });

  it("useAbby onAct sends ACT event", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    let result: any;

    mountWithPlugin(abby, () => {
      result = abby.useAbby("hero");
      return () => h("div");
    });

    await nextTick();
    sendDataMock.mockClear();
    result.onAct();

    expect(sendDataMock).toHaveBeenCalledWith({
      url: baseConfig.apiUrl,
      type: "ACT",
      data: {
        projectId: "proj_1",
        selectedVariant: "a",
        testName: "hero",
      },
    });
  });

  it("useAbby applies lookupObject mapping but sends the raw variant", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    let result: any;

    mountWithPlugin(abby, () => {
      result = abby.useAbby("hero", { a: "Variant A", b: "Variant B" });
      return () => h("div");
    });

    await nextTick();
    expect(result.variant.value).toBe("Variant A");
    expect(sendDataMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "PING",
        data: expect.objectContaining({ selectedVariant: "a" }),
      })
    );

    sendDataMock.mockClear();
    result.onAct();
    expect(sendDataMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "ACT",
        data: expect.objectContaining({ selectedVariant: "a" }),
      })
    );
  });

  it("useAbby variant starts empty when no data is available (SSR-safe)", async () => {
    getProjectDataMock.mockReturnValue({
      tests: {},
      flags: {},
      remoteConfig: {},
    });
    const abby = createAbby({ abbyConfig: baseConfig });
    let result: any;

    mountWithPlugin(abby, () => {
      result = abby.useAbby("hero");
      return () => h("div");
    });

    expect(result.variant.value).toBe("");
  });

  it("loads project data on install when no initialData is provided", async () => {
    const abby = createAbby({ abbyConfig: baseConfig });
    mountWithPlugin(abby, () => () => h("div"));
    await nextTick();
    expect(loadProjectDataMock).toHaveBeenCalledTimes(1);
  });

  it("subscribes on install and refreshes computeds on core updates", async () => {
    const unsubscribe = vi.fn();
    let listener: ((data: any) => void) | undefined;
    subscribeMock.mockImplementation((cb: any) => {
      listener = cb;
      return unsubscribe;
    });

    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    let flag: any;
    const { app } = mountWithPlugin(abby, () => {
      flag = abby.useFeatureFlag("newFeature");
      return () => h("div");
    });

    expect(subscribeMock).toHaveBeenCalledTimes(1);
    expect(flag.value).toBe(true);

    listener?.({
      tests: {},
      flags: { newFeature: { value: false } },
      remoteConfig: {},
    });
    await nextTick();
    expect(flag.value).toBe(false);

    app.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("adapts storage to core's PersistentStorage(key, value, options) contract", () => {
    createAbby({ abbyConfig: baseConfig, initialData });
    const instance = abbyInstances[0];

    // Core calls set(key, value, { expiresInDays }) / get(key).
    instance.testStorage.set("hero", "b", { expiresInDays: 30 });
    expect(instance.testStorage.get("hero")).toBe("b");
    expect(document.cookie).toContain("__abby__ab__proj_1_hero=b");

    instance.flagStorage.set("newFeature", "true");
    expect(instance.flagStorage.get("newFeature")).toBe("true");
    expect(document.cookie).toContain("__abby__ff__proj_1_newFeature=true");

    instance.remoteConfigStorage.set("title", "Hi");
    expect(instance.remoteConfigStorage.get("title")).toBe("Hi");
    expect(document.cookie).toContain("__abby__rc__proj_1_title=Hi");

    expect(instance.testStorage.get("missing")).toBeNull();
  });

  it("storage services use core key helpers and return null when missing", () => {
    const tests = new TestStorageService();
    const flags = new FlagStorageService();
    const remoteConfig = new RemoteConfigStorageService();

    expect(tests.get("proj_1", "hero")).toBeNull();
    tests.set("proj_1", "hero", "a");
    flags.set("proj_1", "hero", "true");
    remoteConfig.set("proj_1", "hero", "x");

    // Same name in all three stores must not overwrite each other.
    expect(tests.get("proj_1", "hero")).toBe("a");
    expect(flags.get("proj_1", "hero")).toBe("true");
    expect(remoteConfig.get("proj_1", "hero")).toBe("x");

    tests.remove("proj_1", "hero");
    expect(tests.get("proj_1", "hero")).toBeNull();
  });

  it("getVariants returns a mutable copy", () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    const variants = abby.getVariants("hero");
    variants.push("c");
    expect(baseConfig.tests.hero.variants).toEqual(["a", "b"]);
    expect(abby.getVariants("hero")).toEqual(["a", "b"]);
  });

  it("throws when hooks are used outside of an installed plugin", () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData });
    const app = createApp(
      defineComponent({
        setup() {
          abby.useFeatureFlag("newFeature");
          return () => h("div");
        },
      })
    );
    expect(() => app.mount(document.createElement("div"))).toThrow(
      /No Abby context found/
    );
  });
});
