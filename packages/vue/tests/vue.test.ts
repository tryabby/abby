import { describe, it, expect, vi, beforeEach } from "vitest";
import { createApp, defineComponent, h, nextTick } from "vue";

const {
  sendDataMock,
  getProjectDataMock,
  initMock,
  loadProjectDataMock,
  subscribeMock,
  updateUserPropertiesMock,
} = vi.hoisted(() => ({
  sendDataMock: vi.fn(),
  getProjectDataMock: vi.fn(),
  initMock: vi.fn(),
  loadProjectDataMock: vi.fn(),
  subscribeMock: vi.fn(),
  updateUserPropertiesMock: vi.fn(),
}));

vi.mock("@tryabby/core", () => {
  class Abby {
    constructor(
      public config: any,
      public testStorage: any,
      public flagStorage: any,
      public remoteConfigStorage: any
    ) {}
    getProjectData = getProjectDataMock;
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
  };
});

import { createAbby } from "../src";

const baseConfig = {
  projectId: "proj_1",
  apiUrl: "https://api.tryabby.com",
  tests: {
    hero: { variants: ["a", "b"] },
  },
  flags: ["newFeature"],
  remoteConfig: { title: "string" },
} as any;

const projectData = {
  tests: { hero: { selectedVariant: "a" } },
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
    getProjectDataMock.mockReturnValue(projectData);
    subscribeMock.mockReturnValue(() => {});
    loadProjectDataMock.mockResolvedValue(undefined);
  });

  it("useFeatureFlag returns the flag value from project data", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData: projectData });
    let flag: any;

    mountWithPlugin(abby, () => {
      flag = abby.useFeatureFlag("newFeature");
      return () => h("div");
    });

    await nextTick();
    expect(flag.value).toBe(true);
  });

  it("useRemoteConfig returns the typed remote config value", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData: projectData });
    let title: any;

    mountWithPlugin(abby, () => {
      title = abby.useRemoteConfig("title");
      return () => h("div");
    });

    await nextTick();
    expect(title.value).toBe("Hello");
  });

  it("useAbby returns the selected variant and sends PING", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData: projectData });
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
    const abby = createAbby({ abbyConfig: baseConfig, initialData: projectData });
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

  it("useAbby applies lookupObject mapping", async () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData: projectData });
    let result: any;

    mountWithPlugin(abby, () => {
      result = abby.useAbby("hero", { a: "Variant A", b: "Variant B" });
      return () => h("div");
    });

    await nextTick();
    expect(result.variant.value).toBe("Variant A");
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

  it("loads project data on mount when no initialData is provided", async () => {
    const abby = createAbby({ abbyConfig: baseConfig });
    mountWithPlugin(abby, () => () => h("div"));
    await nextTick();
    expect(loadProjectDataMock).toHaveBeenCalledTimes(1);
  });

  it("throws when hooks are used outside of an installed plugin", () => {
    const abby = createAbby({ abbyConfig: baseConfig, initialData: projectData });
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
