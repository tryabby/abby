import { renderToString } from "@vue/server-renderer";
import { createApp, defineComponent, h } from "vue";
import { createAbby } from "../src/index";
import { clearCookies } from "./helpers";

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
  it("doesn't render a variant on the server", async () => {
    const { AbbyProvider, useAbby } = createAbby({
      environments: ["", "test"],
      currentEnvironment: "a",
      projectId: "123",
      tests: {
        showFooter: { variants: ["current", "new"] },
      },
    });

    const Child = defineComponent({
      setup() {
        const { variant } = useAbby("showFooter");
        return () =>
          h("div", [
            variant.value
              ? variant.value === "current"
                ? h("span", "Secret")
                : h("span", "Very Secret")
              : h("span", "SSR!"),
          ]);
      },
    });

    const app = createApp({
      render: () =>
        h(
          AbbyProvider,
          {
            initialData: {
              flags: [],
              tests: [{ name: "showFooter", weights: [0.5, 0.5] }],
              remoteConfig: [],
            },
          },
          { default: () => h(Child) }
        ),
    });

    const dom = await renderToString(app);
    expect(dom).toContain("SSR!");
    expect(dom).not.toContain("Secret");
    expect(dom).not.toContain("Very Secret");
  });
});

describe("useFeatureFlag", () => {
  it("renders the correct feature flag on the server", async () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: ["", "test"],
      currentEnvironment: "a",
      projectId: "123",
      flags: ["test", "test2"],
    });

    const Child = defineComponent({
      setup() {
        const test = useFeatureFlag("test");
        const test2 = useFeatureFlag("test2");
        return () =>
          h("div", [
            test.value ? h("span", "Secret") : null,
            test2.value ? h("span", "SUPER SECRET") : null,
          ]);
      },
    });

    const app = createApp({
      render: () =>
        h(
          AbbyProvider,
          {
            initialData: {
              tests: [],
              flags: [
                { value: true, name: "test" },
                { value: false, name: "test2" },
              ],
              remoteConfig: [],
            },
          },
          { default: () => h(Child) }
        ),
    });

    const dom = await renderToString(app);
    expect(dom).toContain("Secret");
    expect(dom).not.toContain("SUPER SECRET");
  });
});

describe("useRemoteConfig", () => {
  it("renders the correct remoteConfig value on the server", async () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: ["", "test"],
      currentEnvironment: "a",
      projectId: "123",
      remoteConfig: {
        remoteConfig1: "String",
      },
    });

    const Child = defineComponent({
      setup() {
        const remoteConfig1 = useRemoteConfig("remoteConfig1");
        return () => h("span", remoteConfig1.value as string);
      },
    });

    const app = createApp({
      render: () =>
        h(
          AbbyProvider,
          {
            initialData: {
              tests: [],
              flags: [],
              remoteConfig: [{ name: "remoteConfig1", value: "FooBar" }],
            },
          },
          { default: () => h(Child) }
        ),
    });

    const dom = await renderToString(app);
    expect(dom).toContain("FooBar");
  });
});
