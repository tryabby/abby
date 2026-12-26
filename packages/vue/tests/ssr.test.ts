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
            variant.value === "" ? h("span", "SSR!") : null,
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

  it("isolates concurrent SSR apps sharing one createAbby instance", async () => {
    const { AbbyPlugin, useFeatureFlag } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["promo"],
    });

    const makeApp = () =>
      createSSRApp(
        defineComponent({
          setup() {
            const promo = useFeatureFlag("promo");
            return () => h("span", promo.value ? "PROMO_ON" : "PROMO_OFF");
          },
        })
      );

    const appA = makeApp();
    const appB = makeApp();

    // Install appA with promo=true, then install appB with promo=false BEFORE rendering appA
    appA.use(AbbyPlugin, {
      initialData: {
        flags: [{ name: "promo", value: true }],
        tests: [],
        remoteConfig: [],
      },
    });
    appB.use(AbbyPlugin, {
      initialData: {
        flags: [{ name: "promo", value: false }],
        tests: [],
        remoteConfig: [],
      },
    });

    const [htmlA, htmlB] = await Promise.all([
      renderToString(appA),
      renderToString(appB),
    ]);

    expect(htmlA).toContain("PROMO_ON");
    expect(htmlA).not.toContain("PROMO_OFF");
    expect(htmlB).toContain("PROMO_OFF");
    expect(htmlB).not.toContain("PROMO_ON");
  });

  it("preserves configured remoteConfig type defaults during SSR when keys are omitted", async () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      remoteConfig: {
        welcomeText: "String",
        limit: "Number",
      },
    });

    const Child = defineComponent({
      setup() {
        const text = useRemoteConfig("welcomeText");
        const limit = useRemoteConfig("limit");
        return () => h("div", `${text.value}|${limit.value}`);
      },
    });

    const app = createSSRApp({
      render: () =>
        h(
          AbbyProvider,
          {
            initialData: {
              flags: [],
              tests: [],
              remoteConfig: [],
            },
          },
          { default: () => h(Child) }
        ),
    });

    const html = await renderToString(app);
    expect(html).toContain("|0");
  });
});
