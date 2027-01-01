import { describe, it, expect, beforeEach } from "vitest";
import { createApp, defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";

// No mocking here: this exercises the real @tryabby/core (built dist, as in
// CI where build:packages runs before test:packages). It covers the paths
// the mocked suite cannot: initialData conversion in abby.init and variant
// persistence through the storage adapter.
const config = {
  projectId: "proj_real",
  currentEnvironment: "production",
  environments: ["development", "production"],
  tests: {
    hero: { variants: ["a", "b"] },
  },
  flags: ["newFeature"],
  remoteConfig: { title: "String" as const },
};

const initialData = {
  tests: [{ name: "hero", weights: [50, 50] }],
  flags: [{ name: "newFeature", value: true }],
  remoteConfig: [{ name: "title", value: "Hello" }],
};

function clearCookies() {
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0]?.trim();
    if (name) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  }
}

describe("@tryabby/vue with real @tryabby/core", () => {
  beforeEach(clearCookies);

  it("hydrates from array-shaped initialData without throwing", async () => {
    const abby = createAbby({ abbyConfig: config, initialData });
    let flag: any;
    let title: any;
    let result: any;

    const app = createApp(
      defineComponent({
        setup() {
          flag = abby.useFeatureFlag("newFeature");
          title = abby.useRemoteConfig("title");
          result = abby.useAbby("hero");
          return () => h("div");
        },
      })
    );
    app.use(abby);
    app.mount(document.createElement("div"));
    await nextTick();

    expect(flag.value).toBe(true);
    expect(title.value).toBe("Hello");
    expect(["a", "b"]).toContain(result.variant.value);
    app.unmount();
  });

  it("persists the assigned variant in the core cookie and reuses it", () => {
    const first = createAbby({ abbyConfig: config, initialData });
    const variant = first.getABTestValue("hero");
    expect(["a", "b"]).toContain(variant);
    expect(document.cookie).toContain(`__abby__ab__proj_real_hero=${variant}`);

    const second = createAbby({ abbyConfig: config, initialData });
    expect(second.getABTestValue("hero")).toBe(variant);
  });

  it("README config shape constructs without throwing", () => {
    expect(() =>
      createAbby({
        abbyConfig: {
          projectId: "YOUR_PROJECT_ID",
          currentEnvironment: "production",
          environments: ["development", "production"],
          tests: { hero: { variants: ["control", "variant"] } },
          flags: ["newFeature"],
          remoteConfig: { title: "String" },
        },
      })
    ).not.toThrow();
  });

  it("returns core remote config defaults before project data loads", () => {
    const abby = createAbby({
      abbyConfig: {
        ...config,
        remoteConfig: { title: "String" as const, amount: "Number" as const },
      },
    });
    // No initialData and not installed: nothing has loaded yet, but the
    // declared non-nullable types must already hold.
    expect(abby.getRemoteConfig("amount")).toBe(0);
    expect(abby.getRemoteConfig("amount").toFixed(2)).toBe("0.00");
    expect(abby.getRemoteConfig("title")).toBe("");

    // Composables need an installed plugin; empty initialData keeps install
    // from fetching while leaving every remote config entry missing.
    const hydrated = createAbby({
      abbyConfig: {
        ...config,
        remoteConfig: { title: "String" as const, amount: "Number" as const },
      },
      initialData: { tests: [], flags: [], remoteConfig: [] },
    });
    let amount: any;
    let variables: any;
    const app = createApp(
      defineComponent({
        setup() {
          amount = hydrated.useRemoteConfig("amount");
          variables = hydrated.useRemoteConfigVariables();
          return () => h("div");
        },
      })
    );
    app.use(hydrated);
    app.mount(document.createElement("div"));
    expect(amount.value).toBe(0);
    expect(variables.value).toEqual({ title: "", amount: 0 });
    app.unmount();
  });

  it("adopts server-selected initialVariants so hydration matches SSR", () => {
    // Simulate the server render: it selects a variant and serializes it.
    const server = createAbby({ abbyConfig: config, initialData });
    const serverVariants = server.getInitialVariants();
    expect(["a", "b"]).toContain(serverVariants.hero);

    // Fresh browser (no cookie yet): the client must reuse the server
    // variant instead of rolling its own.
    clearCookies();
    const client = createAbby({
      abbyConfig: config,
      initialData,
      initialVariants: serverVariants,
    });
    expect(client.getABTestValue("hero")).toBe(serverVariants.hero);
    expect(document.cookie).toContain(
      `__abby__ab__proj_real_hero=${serverVariants.hero}`
    );
  });

  it("never overwrites a persisted variant with initialVariants", () => {
    const first = createAbby({ abbyConfig: config, initialData });
    const sticky = first.getABTestValue("hero");
    const other = sticky === "a" ? "b" : "a";

    const second = createAbby({
      abbyConfig: config,
      initialData,
      initialVariants: { hero: other },
    });
    expect(second.getABTestValue("hero")).toBe(sticky);
  });

  it("applies stored opt-out before adopting initialVariants", () => {
    // Stored consent "false", no assignment cookie yet. Adoption must not
    // write a variant cookie, but the server-selected variant is kept in
    // memory so hydration still matches. Weights [1, 0] make core's own
    // fallback deterministically "a", so "b" can only come from the seed.
    document.cookie = "__abby__ab__proj_real_$_abcc_$=false; path=/";
    const abby = createAbby({
      abbyConfig: { ...config, cookies: {} },
      initialData: {
        ...initialData,
        tests: [{ name: "hero", weights: [1, 0] }],
      },
      initialVariants: { hero: "b" },
    });
    expect(abby.getABTestValue("hero")).toBe("b");
    expect(abby.getInitialVariants()).toEqual({ hero: "b" });
    expect(document.cookie).not.toContain("__abby__ab__proj_real_hero=");
  });

  it("writes no assignment cookie for opted-out visitors without initialVariants", () => {
    document.cookie = "__abby__ab__proj_real_$_abcc_$=false; path=/";
    const abby = createAbby({
      abbyConfig: { ...config, cookies: {} },
      initialData: {
        ...initialData,
        tests: [{ name: "hero", weights: [1, 0] }],
      },
    });
    expect(abby.getABTestValue("hero")).toBe("a");
    expect(document.cookie).not.toContain("__abby__ab__proj_real_hero=");
  });

  it("stored consent true overrides cookies.disableByDefault on adoption", () => {
    document.cookie = "__abby__ab__proj_real_$_abcc_$=true; path=/";
    const abby = createAbby({
      abbyConfig: { ...config, cookies: { disableByDefault: true } },
      initialData: {
        ...initialData,
        tests: [{ name: "hero", weights: [1, 0] }],
      },
      initialVariants: { hero: "b" },
    });
    expect(abby.getABTestValue("hero")).toBe("b");
    expect(document.cookie).toContain("__abby__ab__proj_real_hero=b");
  });

  it("reset clears a seeded variant without writing a cookie", () => {
    document.cookie = "__abby__ab__proj_real_$_abcc_$=false; path=/";
    const abby = createAbby({
      abbyConfig: { ...config, cookies: {} },
      initialData: {
        ...initialData,
        tests: [{ name: "hero", weights: [1, 0] }],
      },
      initialVariants: { hero: "b" },
    });
    expect(abby.getABTestValue("hero")).toBe("b");
    abby.getABResetFunction("hero")();
    expect(abby.getABTestValue("hero")).toBe("a");
    expect(document.cookie).not.toContain("__abby__ab__proj_real_hero=");
  });

  it("reset clears the dev override left by adoption", () => {
    // In development core reads testOverrides first; adoption (and init's
    // setLocalOverrides) must not leave an override that survives reset.
    process.env.NODE_ENV = "development";
    try {
      const abby = createAbby({
        abbyConfig: { ...config, cookies: {} },
        initialData: {
          ...initialData,
          tests: [{ name: "hero", weights: [1, 0] }],
        },
        initialVariants: { hero: "b" },
      });
      expect(abby.getABTestValue("hero")).toBe("b");
      expect(document.cookie).toContain("__abby__ab__proj_real_hero=b");

      abby.getABResetFunction("hero")();
      expect(abby.getABTestValue("hero")).toBe("a");

      // Repeated resets keep working instead of sticking on "b".
      abby.getABResetFunction("hero")();
      expect(abby.getABTestValue("hero")).toBe("a");
    } finally {
      process.env.NODE_ENV = "test";
    }
  });

  it("ignores initialVariants that are not configured variants", () => {
    const abby = createAbby({
      abbyConfig: config,
      initialData,
      initialVariants: { hero: "not-a-variant" },
    });
    expect(["a", "b"]).toContain(abby.getABTestValue("hero"));
    expect(document.cookie).not.toContain("not-a-variant");
  });
});
