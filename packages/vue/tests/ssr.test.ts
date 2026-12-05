import { string } from "@tryabby/core/validation";
// @vitest-environment node
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createAbby } from "../src";

describe("server side rendering", () => {
  it("renders flags and remote config from initialData and no variant", async () => {
    const { AbbyPlugin, useAbby, useFeatureFlag, useRemoteConfig } = createAbby(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        tests: { footer: { variants: ["dark", "light"] } },
        flags: ["newFeature"],
        remoteConfig: { buttonText: "String" },
      }
    );

    const app = createSSRApp(
      defineComponent({
        setup() {
          const { variant } = useAbby("footer");
          const newFeature = useFeatureFlag("newFeature");
          const buttonText = useRemoteConfig("buttonText");
          return () =>
            h("main", [
              h("span", { id: "variant" }, variant.value),
              newFeature.value ? h("p", "new feature") : null,
              h("button", buttonText.value),
            ]);
        },
      })
    );
    app.use(AbbyPlugin, {
      initialData: {
        tests: [{ name: "footer", weights: [1, 1] }],
        flags: [{ name: "newFeature", value: true }],
        remoteConfig: [{ name: "buttonText", value: "Buy now" }],
      },
    });

    const html = await renderToString(app);
    // the variant is only selected on the client to avoid hydration mismatches
    expect(html).toContain('<span id="variant"></span>');
    expect(html).toContain("<p>new feature</p>");
    expect(html).toContain("<button>Buy now</button>");
  });
});

describe("server side rendering: per-app instances", () => {
  const makeAbby = () =>
    createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["newFeature"],
      remoteConfig: { buttonText: "String" },
    });

  const dataFor = (enabled: boolean, text: string) => ({
    tests: [],
    flags: [{ name: "newFeature", value: enabled }],
    remoteConfig: [{ name: "buttonText", value: text }],
  });

  const makeApp = (abby: ReturnType<typeof makeAbby>) =>
    createSSRApp(
      defineComponent({
        setup() {
          const newFeature = abby.useFeatureFlag("newFeature");
          const fromGetter = abby.getFeatureFlagValue("newFeature");
          const buttonText = abby.useRemoteConfig("buttonText");
          return () =>
            h(
              "p",
              `${newFeature.value ? "on" : "off"}:${fromGetter ? "on" : "off"}:${buttonText.value}`
            );
        },
      })
    );

  it("isolates Abby state across concurrent server requests", async () => {
    const abby = makeAbby();
    const renderWith = async (enabled: boolean, text: string) => {
      await Promise.resolve();
      const app = makeApp(abby);
      app.use(abby.AbbyPlugin, { initialData: dataFor(enabled, text) });
      return renderToString(app);
    };

    const [on, off] = await Promise.all([
      renderWith(true, "A"),
      renderWith(false, "B"),
    ]);

    expect(on).toContain("on:on:A");
    expect(off).toContain("off:off:B");
  });

  it("renders each app with its own instance when installs overlap", async () => {
    const abby = makeAbby();
    const first = makeApp(abby);
    first.use(abby.AbbyPlugin, { initialData: dataFor(true, "first") });
    // A second install in the same async context must not replace the
    // instance the first app reads.
    const second = makeApp(abby);
    second.use(abby.AbbyPlugin, { initialData: dataFor(false, "second") });

    expect(await renderToString(first)).toContain("on:on:first");
    expect(await renderToString(second)).toContain("off:off:second");
  });

  it("renders from the caller of an async (Nuxt-style) plugin", async () => {
    const abby = makeAbby();
    const app = makeApp(abby);

    // Like `defineNuxtPlugin(async () => { await ...; app.use(...) })`:
    // the install happens after an await, and the caller renders.
    const plugin = async () => {
      const initialData = await Promise.resolve(dataFor(true, "nuxt"));
      app.use(abby.AbbyPlugin, { initialData });
    };
    await plugin();

    expect(await renderToString(app)).toContain("on:on:nuxt");
  });

  it("lets direct helpers select the app's instance via runWithContext", async () => {
    const abby = makeAbby();
    const app = makeApp(abby);
    app.use(abby.AbbyPlugin, { initialData: dataFor(true, "ctx") });

    expect(
      app.runWithContext(() => abby.getFeatureFlagValue("newFeature"))
    ).toBe(true);
    expect(app.runWithContext(() => abby.getRemoteConfig("buttonText"))).toBe(
      "ctx"
    );
    // A context-free call on the server must not silently read or update
    // the shared instance. Use runWithContext instead.
    expect(() => abby.getFeatureFlagValue("newFeature")).toThrow(
      /runWithContext/
    );
  });

  it("applies updateUserProperties to the installed app only inside runWithContext", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1"],
      user: { plan: string() },
    });

    const initialData = {
      tests: [],
      flags: [
        {
          name: "flag1",
          value: true,
          ruleSet: [
            {
              operator: "and" as const,
              rules: [
                {
                  propertyName: "plan",
                  propertyType: "string" as const,
                  operator: "eq" as const,
                  value: "pro",
                },
              ],
              thenValue: false,
            },
          ],
        },
      ],
      remoteConfig: [],
    };

    const app = createSSRApp(
      defineComponent({
        setup() {
          const flag = abby.useFeatureFlag("flag1");
          return () => h("p", flag.value ? "on" : "off");
        },
      })
    );
    app.use(abby.AbbyPlugin, { initialData });

    expect(() => abby.updateUserProperties({ plan: "pro" })).toThrow(
      /runWithContext/
    );
    // The throw must not have changed the installed app's targeting.
    expect(await renderToString(app)).toContain(">on</p>");

    app.runWithContext(() => abby.updateUserProperties({ plan: "pro" }));
    expect(app.runWithContext(() => abby.getFeatureFlagValue("flag1"))).toBe(
      false
    );
    expect(await renderToString(app)).toContain(">off</p>");
  });
});
