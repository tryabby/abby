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

  it("builds SSR defaults without reading shared core state when initialData is omitted", async () => {
    const { AbbyProvider, useFeatureFlag, updateUserProperties, __abby__ } =
      createAbby({
        environments: ["prod"],
        currentEnvironment: "prod",
        projectId: "123",
        flags: ["proFlag"],
        user: {
          plan: { type: "string" },
        },
      });

    // Pollute shared core instance with a loaded ruleSet and another request's user
    __abby__.init({
      tests: [],
      remoteConfig: [],
      flags: [
        {
          name: "proFlag",
          value: false,
          ruleSet: [
            {
              propertyName: "plan",
              propertyType: "string",
              operator: "eq",
              value: "pro",
              thenValue: true,
            },
          ],
        },
      ],
    });
    updateUserProperties({ plan: "pro" });

    // Next SSR request without initialData must render configured default (false),
    // not the shared core value (true) leaked from the previous request.
    const Child = defineComponent({
      setup() {
        const proFlag = useFeatureFlag("proFlag");
        return () =>
          h("span", proFlag.value ? "LEAKED_PRO" : "ISOLATED_DEFAULT");
      },
    });

    const app = createSSRApp({
      render: () => h(AbbyProvider, null, { default: () => h(Child) }),
    });

    const html = await renderToString(app);
    expect(html).toContain("ISOLATED_DEFAULT");
    expect(html).not.toContain("LEAKED_PRO");
  });

  it("evaluates SSR ruleSet against per-request user and respects devOverrides", async () => {
    process.env.NODE_ENV = "development";
    const { AbbyPlugin, useFeatureFlag, useRemoteConfig } = createAbby({
      environments: ["dev"],
      currentEnvironment: "dev",
      projectId: "123",
      flags: ["tieredFlag", "overrideFlag"],
      remoteConfig: {
        greeting: "String",
        banner: "String",
      },
      user: {
        plan: { type: "string" },
      },
      settings: {
        flags: {
          devOverrides: {
            overrideFlag: true,
          },
        },
        remoteConfig: {
          devOverrides: {
            greeting: "hello",
            banner: "DEV_BANNER",
          },
        },
      },
    });

    const sharedInitialData = {
      tests: [],
      flags: [
        {
          name: "tieredFlag",
          value: false,
          ruleSet: [
            {
              propertyName: "plan",
              propertyType: "string" as const,
              operator: "eq" as const,
              value: "pro",
              thenValue: true,
            },
          ],
        },
        {
          name: "overrideFlag",
          value: false,
        },
      ],
      remoteConfig: [
        {
          name: "greeting",
          value: "hi-free",
          ruleSet: [
            {
              propertyName: "plan",
              propertyType: "string" as const,
              operator: "eq" as const,
              value: "pro",
              thenValue: "hi-pro",
            },
          ],
        },
        {
          name: "banner",
          value: "PROD_BANNER",
        },
      ],
    };

    const makeApp = () =>
      createSSRApp(
        defineComponent({
          setup() {
            const tiered = useFeatureFlag("tieredFlag");
            const override = useFeatureFlag("overrideFlag");
            const greeting = useRemoteConfig("greeting");
            const banner = useRemoteConfig("banner");
            return () =>
              h(
                "div",
                `${tiered.value}|${override.value}|${greeting.value}|${banner.value}`
              );
          },
        })
      );

    // Clear NODE_ENV dev override for ruleSet evaluation first
    process.env.NODE_ENV = "production";
    const proApp = makeApp();
    const freeApp = makeApp();

    proApp.use(AbbyPlugin, {
      initialData: sharedInitialData,
      user: { plan: "pro" },
    });
    freeApp.use(AbbyPlugin, {
      initialData: sharedInitialData,
      user: { plan: "free" },
    });

    const [proHtml, freeHtml] = await Promise.all([
      renderToString(proApp),
      renderToString(freeApp),
    ]);
    expect(proHtml).toContain("true|false|hi-pro|PROD_BANNER");
    expect(freeHtml).toContain("false|false|hi-free|PROD_BANNER");

    // Verify devOverrides take precedence in development mode during SSR
    process.env.NODE_ENV = "development";
    const devApp = makeApp();
    devApp.use(AbbyPlugin, {
      initialData: sharedInitialData,
      user: { plan: "free" },
    });
    const devHtml = await renderToString(devApp);
    expect(devHtml).toContain("false|true|hello|DEV_BANNER");
  });

  it("applies flag fallbackValues and explicit defaultValue during SSR when initialData is omitted", async () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      flags: ["fbFlag", "argFlag", "suppliedFalseFlag"],
      settings: {
        flags: {
          fallbackValues: {
            fbFlag: true,
            suppliedFalseFlag: true,
          },
        },
      },
    });

    const Child = defineComponent({
      setup() {
        const fb = useFeatureFlag("fbFlag");
        const arg = useFeatureFlag("argFlag", true);
        const supplied = useFeatureFlag("suppliedFalseFlag", true);
        return () => h("div", `${fb.value}|${arg.value}|${supplied.value}`);
      },
    });

    // Without initialData: fbFlag=true (fallback), argFlag=true (call-site default), suppliedFalseFlag=true (fallback)
    const appNoData = createSSRApp({
      render: () => h(AbbyProvider, null, { default: () => h(Child) }),
    });
    const htmlNoData = await renderToString(appNoData);
    expect(htmlNoData).toContain("true|true|true");

    // With initialData explicitly setting suppliedFalseFlag=false: false overrides fallbackValues: true
    const appWithData = createSSRApp({
      render: () =>
        h(
          AbbyProvider,
          {
            initialData: {
              tests: [],
              flags: [{ name: "suppliedFalseFlag", value: false }],
              remoteConfig: [],
            },
          },
          { default: () => h(Child) }
        ),
    });
    const htmlWithData = await renderToString(appWithData);
    expect(htmlWithData).toContain("true|true|false");
  });

  it("does not mutate caller config.tests during SSR snapshot construction", async () => {
    const testsConfig = {
      hero: { variants: ["A", "B"] as const },
    };
    const { AbbyProvider, useAbby } = createAbby({
      environments: ["prod"],
      currentEnvironment: "prod",
      projectId: "123",
      tests: testsConfig,
    });

    const Child = defineComponent({
      setup() {
        const { variant } = useAbby("hero");
        return () => h("span", variant.value);
      },
    });

    const app = createSSRApp({
      render: () =>
        h(
          AbbyProvider,
          {
            initialData: {
              tests: [{ name: "hero", weights: [0.2, 0.8] }],
              flags: [],
              remoteConfig: [],
            },
          },
          { default: () => h(Child) }
        ),
    });

    await renderToString(app);
    expect(
      (testsConfig.hero as Record<string, unknown>).weights
    ).toBeUndefined();
    expect(
      (testsConfig.hero as Record<string, unknown>).selectedVariant
    ).toBeUndefined();
  });
});
