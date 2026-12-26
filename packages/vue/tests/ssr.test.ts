import { HttpService } from "@tryabby/core";
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createAbby } from "../src";

const OLD_ENV = process.env;

beforeEach(() => {
  vi.restoreAllMocks();
  process.env = { ...OLD_ENV };
});

afterAll(() => {
  process.env = OLD_ENV;
});

describe("SSR", () => {
  it("does not render an A/B variant or send PING on the server", async () => {
    const sendSpy = vi.spyOn(HttpService, "sendData");
    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        showFooter: {
          variants: ["current", "new"],
        },
      },
    });

    const Child = defineComponent({
      setup() {
        const { variant } = useAbby("showFooter");
        return () =>
          h("div", [
            (variant.value as string) === "" ? h("span", "SSR!") : null,
            variant.value === "current" ? h("span", "Secret") : null,
            variant.value === "new" ? h("span", "Very Secret") : null,
          ]);
      },
    });

    const app = createSSRApp({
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

    const html = await renderToString(app);
    expect(html).toContain("SSR!");
    expect(html).not.toContain("Secret");
    expect(html).not.toContain("Very Secret");
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it("renders feature flags from initialData on the server", async () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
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

    const app = createSSRApp({
      render: () =>
        h(
          AbbyProvider,
          {
            initialData: {
              flags: [
                { name: "test", value: true },
                { name: "test2", value: false },
              ],
              tests: [],
              remoteConfig: [],
            },
          },
          { default: () => h(Child) }
        ),
    });

    const html = await renderToString(app);
    expect(html).toContain("Secret");
    expect(html).not.toContain("SUPER SECRET");
  });

  it("renders remoteConfig values from initialData on the server via AbbyPlugin", async () => {
    const { AbbyPlugin, useRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: { remoteConfig1: "String" },
    });

    const app = createSSRApp(
      defineComponent({
        setup() {
          const remoteConfig1 = useRemoteConfig("remoteConfig1");
          return () => h("span", remoteConfig1.value);
        },
      })
    );

    app.use(AbbyPlugin, {
      initialData: {
        flags: [],
        tests: [],
        remoteConfig: [{ name: "remoteConfig1", value: "FooBar" }],
      },
    });

    const html = await renderToString(app);
    expect(html).toContain("FooBar");
  });
});
