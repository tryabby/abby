import { AbbyEventType, HttpService } from "@tryabby/core";
import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";
import { withSetup } from "./utils";

function clearCookies() {
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0].trim();
    if (name)
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
}

beforeEach(() => {
  clearCookies();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useAbby", () => {
  it("returns a variant of the test", () => {
    const variants = ["OldFooter", "NewFooter"] as const;
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants } },
    });

    const { result } = withSetup(() => useAbby("test"), AbbyPlugin);
    expect(variants).toContain(result.variant.value);
  });

  it("persists a newly selected variant", () => {
    const spy = vi.spyOn(TestStorageService, "set");
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    withSetup(() => useAbby("test"), AbbyPlugin);
    expect(spy).toHaveBeenCalled();
  });

  it("uses the persisted value", () => {
    const persistedValue = "SimonsText";
    const getSpy = vi
      .spyOn(TestStorageService, "get")
      .mockReturnValue(persistedValue);
    const setSpy = vi.spyOn(TestStorageService, "set");

    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: {
          variants: ["SimonsText", "MatthiasText", "TomsText", "TimsText"],
        },
      },
    });

    const { result } = withSetup(() => useAbby("test"), AbbyPlugin);

    expect(getSpy).toHaveBeenCalled();
    // the stored value should not be overwritten
    expect(setSpy).not.toHaveBeenCalled();
    expect(result.variant.value).toEqual(persistedValue);
  });

  it("returns the value of the lookup object", () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("OldFooter");
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const { result } = withSetup(
      () => useAbby("test", { OldFooter: "old", NewFooter: "new" }),
      AbbyPlugin
    );
    expect(result.variant.value).toBe("old");
  });

  it("sends a ping when a variant is shown and an act on onAct()", () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("NewFooter");
    const sendSpy = vi
      .spyOn(HttpService, "sendData")
      .mockImplementation(() => undefined as any);

    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const { result } = withSetup(() => useAbby("test"), AbbyPlugin);
    return nextTick().then(() => {
      expect(sendSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: AbbyEventType.PING,
          data: {
            projectId: "123",
            selectedVariant: "NewFooter",
            testName: "test",
          },
        })
      );

      result.onAct();
      expect(sendSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: AbbyEventType.ACT,
          data: {
            projectId: "123",
            selectedVariant: "NewFooter",
            testName: "test",
          },
        })
      );
    });
  });

  it("renders the variant inside a template after mount", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("NewFooter");
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const wrapper = mount(
      defineComponent({
        setup() {
          const { variant } = useAbby("test", {
            OldFooter: "Old footer",
            NewFooter: "New footer",
          });
          return () => h("footer", variant.value);
        },
      }),
      { global: { plugins: [AbbyPlugin] } }
    );

    // nothing is rendered before mount to avoid SSR hydration mismatches
    await nextTick();
    expect(wrapper.text()).toBe("New footer");
  });

  it("does not send a PING before the component mounts", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("NewFooter");
    const sendSpy = vi
      .spyOn(HttpService, "sendData")
      .mockImplementation(() => undefined as any);

    const { AbbyPlugin, useAbby, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const { Suspense } = await import("vue");
    const { flushPromises } = await import("@vue/test-utils");

    let releaseSetup!: () => void;
    const setupReleased = new Promise<void>((r) => {
      releaseSetup = r;
    });
    let setupRan!: () => void;
    const setupStarted = new Promise<void>((r) => {
      setupRan = r;
    });

    const AsyncChild = defineComponent({
      async setup() {
        const { variant } = useAbby("test");
        setupRan();
        await setupReleased;
        return () => h("div", variant.value);
      },
    });

    mount(
      defineComponent({
        setup() {
          return () => h(Suspense, null, { default: () => h(AsyncChild) });
        },
      }),
      {
        global: {
          plugins: [
            [
              AbbyPlugin,
              {
                initialData: {
                  tests: [{ name: "test", weights: [1, 1] }],
                  flags: [],
                  remoteConfig: [],
                },
              },
            ],
          ],
        },
      }
    );

    await setupStarted;
    // Project data arriving/changing before mount must not send a PING.
    __abby__.init({
      tests: [{ name: "test", weights: [0, 1] }],
      flags: [],
      remoteConfig: [],
    });
    await nextTick();
    expect(sendSpy).not.toHaveBeenCalled();

    releaseSetup();
    await flushPromises();
    await vi.waitFor(() => expect(sendSpy).toHaveBeenCalled());
    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AbbyEventType.PING,
        data: {
          projectId: "123",
          selectedVariant: "NewFooter",
          testName: "test",
        },
      })
    );
  });

  it("does not expose a variant before the component mounts", async () => {
    const getSpy = vi
      .spyOn(TestStorageService, "get")
      .mockReturnValue("OldFooter");

    const { AbbyPlugin, useAbby, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const { Suspense } = await import("vue");
    const { flushPromises } = await import("@vue/test-utils");

    let releaseSetup!: () => void;
    const setupReleased = new Promise<void>((r) => {
      releaseSetup = r;
    });
    let setupRan!: () => void;
    const setupStarted = new Promise<void>((r) => {
      setupRan = r;
    });
    let variantRef: { value: string } | undefined;

    const AsyncChild = defineComponent({
      async setup() {
        const { variant } = useAbby("test");
        variantRef = variant;
        setupRan();
        await setupReleased;
        return () => h("div", variant.value);
      },
    });

    mount(
      defineComponent({
        setup() {
          return () => h(Suspense, null, { default: () => h(AsyncChild) });
        },
      }),
      {
        global: {
          plugins: [
            [
              AbbyPlugin,
              {
                initialData: {
                  tests: [{ name: "test", weights: [1, 1] }],
                  flags: [],
                  remoteConfig: [],
                },
              },
            ],
          ],
        },
      }
    );

    await setupStarted;
    // Project data changing while setup is suspended must not fill the
    // variant; the first render still has to be empty.
    // Switch the stored variant so readVariant actually changes; a
    // same-value init would not run the watcher and would miss a
    // missing pre-mount guard.
    getSpy.mockReturnValue("NewFooter");
    __abby__.init({
      tests: [{ name: "test", weights: [0, 1] }],
      flags: [],
      remoteConfig: [],
    });
    await nextTick();
    expect(variantRef?.value).toBe("");

    releaseSetup();
    await flushPromises();
    expect(variantRef?.value).toBe("NewFooter");
  });

  it("sends exactly one PING on mount and one per later variant change", async () => {
    const getSpy = vi
      .spyOn(TestStorageService, "get")
      .mockReturnValue("NewFooter");
    const sendSpy = vi
      .spyOn(HttpService, "sendData")
      .mockImplementation(() => undefined as any);

    const { AbbyPlugin, useAbby, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const { result } = withSetup(() => useAbby("test"), AbbyPlugin);
    await nextTick();

    const pings = () =>
      sendSpy.mock.calls.filter((c) => c[0]?.type === AbbyEventType.PING);

    expect(pings()).toHaveLength(1);
    expect(pings()[0][0]).toEqual(
      expect.objectContaining({
        type: AbbyEventType.PING,
        data: {
          projectId: "123",
          selectedVariant: "NewFooter",
          testName: "test",
        },
      })
    );

    getSpy.mockReturnValue("OldFooter");
    __abby__.init({
      tests: [{ name: "test", weights: [1, 1] }],
      flags: [],
      remoteConfig: [],
    });
    await nextTick();

    expect(pings()).toHaveLength(2);
    expect(pings()[1][0]).toEqual(
      expect.objectContaining({
        type: AbbyEventType.PING,
        data: {
          projectId: "123",
          selectedVariant: "OldFooter",
          testName: "test",
        },
      })
    );

    // A second change to the same variant must not send another PING.
    __abby__.init({
      tests: [{ name: "test", weights: [1, 1] }],
      flags: [],
      remoteConfig: [],
    });
    await nextTick();
    expect(pings()).toHaveLength(2);

    result.onAct();
    expect(pings()).toHaveLength(2);
  });

  it("throws a helpful error without the plugin", () => {
    const { useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["A", "B"] } },
    });
    expect(() => useAbby("test")).toThrowError(/Abby plugin/);
  });
});
