import {
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
} from "@tryabby/core";
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";
import { isDevEnvironment } from "../src/createAbby";

const mockInitialData: AbbyDataResponse = {
  tests: [
    {
      name: "ctaColor",
      weights: [1, 0],
    },
  ],
  flags: [
    { name: "newNavbar", value: true },
    { name: "betaFeature", value: false },
  ],
  remoteConfig: [
    { name: "heroTitle", value: "Welcome" },
    { name: "maxItems", value: 25 },
  ],
};

describe("@tryabby/vue composables", () => {
  it("provides reactive variant, fires PING on mount, and sends ACT on onAct", async () => {
    const sendSpy = vi
      .spyOn(HttpService, "sendData")
      .mockImplementation(() => Promise.resolve() as any);

    const { AbbyProvider, useAbby } = createAbby({
      projectId: "proj-vue-1",
      environments: ["prod"],
      currentEnvironment: "prod",
      tests: {
        ctaColor: { variants: ["blue", "green"] },
      },
      flags: ["newNavbar", "betaFeature"],
      remoteConfig: {
        heroTitle: "String",
        maxItems: "Number",
      },
    });

    let triggerAct: (() => void) | undefined;

    const Child = defineComponent({
      setup() {
        const { variant, onAct } = useAbby("ctaColor");
        triggerAct = onAct;
        return () => h("button", { "data-testid": "btn" }, variant.value);
      },
    });

    const wrapper = mount(
      defineComponent({
        setup() {
          return () =>
            h(
              AbbyProvider,
              { initialData: mockInitialData },
              { default: () => h(Child) }
            );
        },
      })
    );

    await nextTick();
    expect(wrapper.find('[data-testid="btn"]').text()).toBe("blue");

    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AbbyEventType.PING,
        data: expect.objectContaining({
          projectId: "proj-vue-1",
          selectedVariant: "blue",
          testName: "ctaColor",
        }),
      })
    );

    triggerAct?.();
    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AbbyEventType.ACT,
        data: expect.objectContaining({
          projectId: "proj-vue-1",
          selectedVariant: "blue",
          testName: "ctaColor",
        }),
      })
    );
  });

  it("supports lookupObject mapping, feature flags, and remote config via AbbyPlugin", async () => {
    vi.spyOn(HttpService, "sendData").mockImplementation(
      () => Promise.resolve() as any
    );

    const {
      AbbyPlugin,
      useAbby,
      useFeatureFlag,
      useFeatureFlags,
      useRemoteConfig,
      useRemoteConfigVariables,
    } = createAbby({
      projectId: "proj-vue-2",
      environments: ["prod"],
      currentEnvironment: "prod",
      tests: {
        ctaColor: { variants: ["blue", "green"] },
      },
      flags: ["newNavbar", "betaFeature"],
      remoteConfig: {
        heroTitle: "String",
        maxItems: "Number",
      },
    });

    const Consumer = defineComponent({
      setup() {
        const { variant } = useAbby("ctaColor", {
          blue: "Buy Now",
          green: "Get Started",
        });
        const newNavbar = useFeatureFlag("newNavbar");
        const allFlags = useFeatureFlags();
        const heroTitle = useRemoteConfig("heroTitle");
        const maxItems = useRemoteConfig("maxItems");
        const allConfigs = useRemoteConfigVariables();
        return () =>
          h("div", [
            h("span", { "data-testid": "label" }, variant.value),
            h("span", { "data-testid": "flag" }, String(newNavbar.value)),
            h(
              "span",
              { "data-testid": "rc" },
              `${heroTitle.value}:${maxItems.value}`
            ),
            h(
              "span",
              { "data-testid": "counts" },
              `${allFlags.value.length}/${allConfigs.value.length}`
            ),
          ]);
      },
    });

    const wrapper = mount(Consumer, {
      global: {
        plugins: [[AbbyPlugin, { initialData: mockInitialData }]],
      },
    });

    await nextTick();
    expect(wrapper.find('[data-testid="label"]').text()).toBe("Buy Now");
    expect(wrapper.find('[data-testid="flag"]').text()).toBe("true");
    expect(wrapper.find('[data-testid="rc"]').text()).toBe("Welcome:25");
    expect(wrapper.find('[data-testid="counts"]').text()).toBe("2/2");
  });

  it("throws a helpful error when composables are called outside AbbyProvider or AbbyPlugin", () => {
    const { useFeatureFlag } = createAbby({
      projectId: "proj-vue-3",
      environments: ["prod"],
      currentEnvironment: "prod",
      flags: ["newNavbar"],
    });

    const Orphan = defineComponent({
      setup() {
        useFeatureFlag("newNavbar");
        return () => h("div");
      },
    });

    expect(() => mount(Orphan)).toThrow(/AbbyProvider|AbbyPlugin/);
  });

  it("resolves configured fallbackValues when snapshot omits a flag or remote config key", async () => {
    const { AbbyPlugin, useFeatureFlag, useRemoteConfig } = createAbby({
      projectId: "proj-vue-fallback",
      environments: ["prod"],
      currentEnvironment: "prod",
      flags: ["missingFlag"],
      remoteConfig: {
        missingTitle: "String",
      },
      settings: {
        flags: {
          fallbackValues: { missingFlag: true },
        },
        remoteConfig: {
          fallbackValues: { missingTitle: "Fallback Hero" },
        },
      },
    });

    const Consumer = defineComponent({
      setup() {
        const flag = useFeatureFlag("missingFlag");
        const title = useRemoteConfig("missingTitle");
        return () =>
          h("div", { "data-testid": "fb" }, `${flag.value}:${title.value}`);
      },
    });

    const wrapper = mount(Consumer, {
      global: {
        plugins: [
          [
            AbbyPlugin,
            { initialData: { tests: [], flags: [], remoteConfig: [] } },
          ],
        ],
      },
    });

    await nextTick();
    expect(wrapper.find('[data-testid="fb"]').text()).toBe(
      "true:Fallback Hero"
    );
  });

  it("cleans up subscription on app.unmount() even when app.onUnmount is unavailable (Vue 3.3/3.4)", () => {
    const { AbbyPlugin, __abby__ } = createAbby({
      projectId: "proj-vue-unmount",
      environments: ["prod"],
      currentEnvironment: "prod",
      flags: ["newNavbar"],
    });

    const unsubSpy = vi.fn();
    vi.spyOn(__abby__, "subscribe").mockReturnValue(unsubSpy);

    const origUnmount = vi.fn();
    const fakeApp: any = {
      provide: vi.fn(),
      unmount: origUnmount,
    };

    AbbyPlugin.install?.(fakeApp, {
      initialData: { tests: [], flags: [], remoteConfig: [] },
    });
    expect(unsubSpy).not.toHaveBeenCalled();

    fakeApp.unmount();
    expect(unsubSpy).toHaveBeenCalledTimes(1);
    expect(origUnmount).toHaveBeenCalledTimes(1);
  });

  it("returns type defaults when remoteConfig snapshot omits a key without fallback settings", async () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      projectId: "proj-vue-rc-default",
      environments: ["prod"],
      currentEnvironment: "prod",
      remoteConfig: {
        heroTitle: "String",
        maxItems: "Number",
        layout: "JSON",
      },
    });

    const Consumer = defineComponent({
      setup() {
        const title = useRemoteConfig("heroTitle");
        const maxItems = useRemoteConfig("maxItems");
        const layout = useRemoteConfig("layout");
        return () =>
          h(
            "div",
            `${JSON.stringify(title.value)}|${maxItems.value}|${JSON.stringify(layout.value)}`
          );
      },
    });

    const wrapper = mount(AbbyProvider, {
      props: {
        initialData: { tests: [], flags: [], remoteConfig: [] },
      },
      slots: { default: () => h(Consumer) },
    });
    await nextTick();
    expect(wrapper.text()).toBe('""|0|{}');
  });

  it("hides devtools outside development unless dangerouslyForceShow is set", async () => {
    expect(isDevEnvironment({ nodeEnv: undefined, metaEnv: undefined })).toBe(
      false
    );
    expect(
      isDevEnvironment({
        nodeEnv: undefined,
        metaEnv: { MODE: "production", DEV: false },
      })
    ).toBe(false);
    expect(
      isDevEnvironment({
        nodeEnv: undefined,
        metaEnv: { MODE: "development", DEV: true },
      })
    ).toBe(true);
    expect(isDevEnvironment({ nodeEnv: "production" })).toBe(false);
    expect(isDevEnvironment({ nodeEnv: "development" })).toBe(true);

    const { withDevtools } = createAbby({
      projectId: "proj-vue-devtools",
      environments: ["prod"],
      currentEnvironment: "prod",
    });

    const destroyFn = vi.fn();
    const factory = { create: vi.fn(() => destroyFn) };

    const origNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const HiddenDevtools = withDevtools(factory);
      mount(HiddenDevtools);
      await nextTick();
      expect(factory.create).not.toHaveBeenCalled();

      const ForcedDevtools = withDevtools(factory, {
        dangerouslyForceShow: true,
      });
      const w = mount(ForcedDevtools);
      await nextTick();
      expect(factory.create).toHaveBeenCalledTimes(1);
      w.unmount();
      expect(destroyFn).toHaveBeenCalledTimes(1);
    } finally {
      process.env.NODE_ENV = origNodeEnv;
    }
  });
});
