/**
 * Server rendering without any browser globals.
 *
 * This suite runs in the node environment, so `window` and `document` are not
 * defined. The other SSR tests inherit jsdom, where they are. Without this file
 * the guards which skip the cookie storage on the server would never be
 * exercised.
 */
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createAbby } from "../src";

describe("server rendering", () => {
  it("has no browser globals", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
  });

  it("renders flags and remote config from initialData", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["beta"],
      remoteConfig: { headline: "String" },
    });

    const Component = defineComponent({
      setup() {
        const beta = abby.useFeatureFlag("beta");
        const headline = abby.useRemoteConfig("headline");
        return () =>
          h("div", `${beta.value ? "beta" : "stable"}:${headline.value}`);
      },
    });

    const app = createSSRApp(Component);
    app.use(abby.AbbyPlugin, {
      initialData: {
        flags: [{ name: "beta", value: true }],
        tests: [],
        remoteConfig: [{ name: "headline", value: "Hello" }],
      },
    });

    const html = await renderToString(app);

    expect(html).toContain("beta:Hello");
  });

  it("does not assign or persist a variant on the server", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        hero: { variants: ["current", "new"] as const },
      },
    });

    const Component = defineComponent({
      setup() {
        const { variant } = abby.useAbby("hero");
        return () => h("span", variant.value || "empty");
      },
    });

    const app = createSSRApp(Component);
    app.use(abby.AbbyPlugin, {
      initialData: {
        flags: [],
        tests: [{ name: "hero", weights: [0, 1] }],
        remoteConfig: [],
      },
    });

    const html = await renderToString(app);

    // the server does not know the user's variant, so nothing is rendered
    expect(html).toContain("empty");
    expect(html).not.toContain("current");
    expect(html).not.toContain("new");
  });

  it("keeps two server renders apart", async () => {
    const abby = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["beta"],
    });

    const render = async (value: boolean) => {
      const Component = defineComponent({
        setup() {
          const beta = abby.useFeatureFlag("beta");
          return () => h("span", String(beta.value));
        },
      });

      const app = createSSRApp(Component);
      app.use(abby.AbbyPlugin, {
        initialData: {
          flags: [{ name: "beta", value }],
          tests: [],
          remoteConfig: [],
        },
      });

      return renderToString(app);
    };

    const [first, second] = await Promise.all([render(true), render(false)]);

    // a shared instance would leak the second render's data into the first one
    expect(first).toContain("true");
    expect(second).toContain("false");
  });
});
