import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createAbby } from "../src";

describe("useAbby", () => {
  it("doesn't render a variant on the server", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        showFooter: {
          variants: ["current", "new"] as const,
        },
      },
    });

    const ComponentWithABTest = defineComponent({
      setup() {
        const { variant } = abby.useAbby("showFooter");
        return () => {
          if (variant.value === "") return h("span", "SSR!");
          if (variant.value === "current") return h("span", "Secret");
          return h("span", "Very Secret");
        };
      },
    });

    const app = createSSRApp(ComponentWithABTest);
    app.use(abby.AbbyPlugin, {
      initialData: {
        flags: [],
        tests: [{ name: "showFooter", weights: [0.5, 0.5] }],
        remoteConfig: [],
      },
    });

    const html = await renderToString(app);

    expect(html).toContain("SSR!");
    expect(html).not.toContain("Secret");
    expect(html).not.toContain("Very Secret");
  });
});

describe("useFeatureFlag", () => {
  it("renders the correct feature flag on the server", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["test", "test2"],
    });

    const ComponentWithFF = defineComponent({
      setup() {
        const test = abby.useFeatureFlag("test");
        const test2 = abby.useFeatureFlag("test2");
        return () =>
          h("div", [
            test.value ? h("span", "Secret") : null,
            test2.value ? h("span", "SUPER SECRET") : null,
          ]);
      },
    });

    const app = createSSRApp(ComponentWithFF);
    app.use(abby.AbbyPlugin, {
      initialData: {
        flags: [
          { value: true, name: "test" },
          { value: false, name: "test2" },
        ],
        tests: [],
        remoteConfig: [],
      },
    });

    const html = await renderToString(app);

    expect(html).toContain("Secret");
    expect(html).not.toContain("SUPER SECRET");
  });
});

describe("useRemoteConfig", () => {
  it("renders the correct remote config value on the server", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: { remoteConfig1: "String" },
    });

    const ComponentWithRC = defineComponent({
      setup() {
        const remoteConfig1 = abby.useRemoteConfig("remoteConfig1");
        return () => h("span", String(remoteConfig1.value));
      },
    });

    const app = createSSRApp(ComponentWithRC);
    app.use(abby.AbbyPlugin, {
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
