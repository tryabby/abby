import {
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
} from "@tryabby/core";
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";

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
});
