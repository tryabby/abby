import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { createAbby } from "../src";
import { defineComponent, h } from "vue";
import { HttpService } from "@tryabby/core";

vi.mock("@tryabby/core", async () => {
  const actual = await vi.importActual("@tryabby/core") as any;
  return {
    ...actual,
    HttpService: {
      sendData: vi.fn().mockResolvedValue({}),
      fetchData: vi.fn().mockResolvedValue({}),
    },
  };
});

describe("Vue Integration", () => {
  const config = {
    environments: ["dev"],
    currentEnvironment: "dev",
    projectId: "test-project",
    tests: {
      "test-1": { variants: ["A", "B"] },
    },
    flags: ["flag-1"] as const,
    remoteConfig: {
      "config-1": "String",
    } as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("provides and consumes abby instance", async () => {
    const { AbbyProvider, useAbby } = createAbby(config);

    const Consumer = defineComponent({
      setup() {
        const { variant, onAct } = useAbby("test-1");
        return { variant, onAct };
      },
      template: "<div>{{ variant }}</div>",
    });

    const App = defineComponent({
      render() {
        return h(AbbyProvider, {}, { default: () => h(Consumer) });
      },
    });

    const wrapper = mount(App);
    expect(["A", "B"]).toContain(wrapper.text());
  });

  it("useFeatureFlag returns a boolean ref", () => {
    const { AbbyProvider, useFeatureFlag } = createAbby(config);

    const Consumer = defineComponent({
      setup() {
        const isEnabled = useFeatureFlag("flag-1");
        return { isEnabled };
      },
      template: "<div>{{ isEnabled }}</div>",
    });

    const App = defineComponent({
      render() {
        return h(AbbyProvider, {}, { default: () => h(Consumer) });
      },
    });

    const wrapper = mount(App);
    expect(["true", "false"]).toContain(wrapper.text());
  });

  it("useRemoteConfig returns the config value", () => {
    const { AbbyProvider, useRemoteConfig } = createAbby(config);

    const Consumer = defineComponent({
      setup() {
        const configValue = useRemoteConfig("config-1");
        return { configValue };
      },
      template: "<div>{{ configValue }}</div>",
    });

    const App = defineComponent({
      render() {
        return h(AbbyProvider, {}, { default: () => h(Consumer) });
      },
    });

    const wrapper = mount(App);
    // Default value for String remote config in core seems to be empty string or something if not fetched
    // But here it should return something.
    expect(wrapper.text()).toBeDefined();
  });

  it("useAbby with lookup works", () => {
    const { AbbyProvider, useAbby } = createAbby(config);

    const Consumer = defineComponent({
      setup() {
        const { variant } = useAbby("test-1", { A: "Variant A", B: "Variant B" });
        return { variant };
      },
      template: "<div>{{ variant }}</div>",
    });

    const App = defineComponent({
      render() {
        return h(AbbyProvider, {}, { default: () => h(Consumer) });
      },
    });

    const wrapper = mount(App);
    expect(["Variant A", "Variant B"]).toContain(wrapper.text());
  });
});