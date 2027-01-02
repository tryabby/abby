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

  it("explicit updateLocalVariant override beats the adopted seed", async () => {
    // Opted out, core's own pick is "a" (weights [1,0,0]), seed is "b",
    // explicit override is "c": all three layers are distinguishable.
    document.cookie = "__abby__ab__proj_real_$_abcc_$=false; path=/";
    const abby = createAbby({
      abbyConfig: {
        ...config,
        tests: { hero: { variants: ["a", "b", "c"] } },
        cookies: {},
      },
      initialData: {
        ...initialData,
        tests: [{ name: "hero", weights: [1, 0, 0] }],
      },
      initialVariants: { hero: "b" },
    });
    let result: any;
    const app = createApp(
      defineComponent({
        setup() {
          result = abby.useAbby("hero");
          return () => h("div");
        },
      })
    );
    app.use(abby);
    app.mount(document.createElement("div"));
    expect(result.variant.value).toBe("b");

    // An ordinary core sync (flag update) keeps the seed.
    abby.__abby__.updateFlag("newFeature", false);
    await nextTick();
    expect(result.variant.value).toBe("b");
    expect(abby.getABTestValue("hero")).toBe("b");

    // An explicit override wins everywhere, still without persisting
    // anything for the opted-out visitor.
    abby.__abby__.updateLocalVariant("hero", "c");
    await nextTick();
    expect(result.variant.value).toBe("c");
    expect(abby.getABTestValue("hero")).toBe("c");
    expect(abby.getInitialVariants()).toEqual({ hero: "c" });
    expect(document.cookie).not.toContain("__abby__ab__proj_real_hero=");
    app.unmount();
  });

  it("stale or malformed override cookies do not abort creation", () => {
    document.cookie = "__abby__ab__proj_real_$_abcc_$=false; path=/";
    // Remote-config override for a key that is no longer configured,
    // a malformed JSON value for a configured JSON key, and a cookie
    // whose value is not valid %-encoding.
    document.cookie = "__abby__rc__proj_real_removedKey=whatever; path=/";
    document.cookie = "__abby__rc__proj_real_opts=not-json; path=/";
    document.cookie = "broken=%E0%A4%A; path=/";
    let abby: any;
    expect(() => {
      abby = createAbby({
        abbyConfig: {
          ...config,
          remoteConfig: { title: "String" as const, opts: "JSON" as const },
          cookies: {},
        },
        initialData: {
          ...initialData,
          tests: [{ name: "hero", weights: [1, 0] }],
        },
        initialVariants: { hero: "b" },
      });
    }).not.toThrow();
    // Early opt-out was still applied: seed kept in memory, no cookie.
    expect(abby!.getABTestValue("hero")).toBe("b");
    expect(document.cookie).not.toContain("__abby__ab__proj_real_hero=");
  });

  it("getInitialVariants includes a seed before project data loads", () => {
    document.cookie = "__abby__ab__proj_real_$_abcc_$=false; path=/";
    const abby = createAbby({
      abbyConfig: { ...config, cookies: {} },
      initialVariants: { hero: "b" },
    });
    expect(abby.getInitialVariants()).toEqual({ hero: "b" });
    expect(abby.getABTestValue("hero")).toBe("b");
  });

  it("enableCookies refreshes accessors without a reload", async () => {
    document.cookie = "__abby__ab__proj_real_$_abcc_$=false; path=/";
    const abby = createAbby({
      abbyConfig: { ...config, cookies: {} },
      initialData: {
        ...initialData,
        tests: [{ name: "hero", weights: [1, 0] }],
      },
      initialVariants: { hero: "b" },
    });
    let result: any;
    const app = createApp(
      defineComponent({
        setup() {
          result = abby.useAbby("hero");
          return () => h("div");
        },
      })
    );
    app.use(abby);
    app.mount(document.createElement("div"));
    expect(result.variant.value).toBe("b");
    expect(abby.getABTestValue("hero")).toBe("b");

    abby.__abby__.enableCookies();
    await nextTick();
    // Core persists its own pick ("a"); both accessors agree on it now.
    expect(document.cookie).toContain("__abby__ab__proj_real_hero=a");
    expect(result.variant.value).toBe("a");
    expect(abby.getABTestValue("hero")).toBe("a");
    expect(abby.getInitialVariants()).toEqual({ hero: "a" });
    app.unmount();
  });

  it("feature flag accessors fall back to core when the entry is missing", () => {
    const abby = createAbby({
      abbyConfig: {
        ...config,
        settings: { flags: { fallbackValues: { newFeature: true } } },
      },
      // Empty flags response: no entry for newFeature at all.
      initialData: {
        tests: [{ name: "hero", weights: [1, 0] }],
        flags: [],
        remoteConfig: [],
      },
    });
    expect(abby.getFeatureFlagValue("newFeature")).toBe(true);

    let flag: any;
    let flags: any;
    const app = createApp(
      defineComponent({
        setup() {
          flag = abby.useFeatureFlag("newFeature");
          flags = abby.useFeatureFlags();
          return () => h("div");
        },
      })
    );
    app.use(abby);
    app.mount(document.createElement("div"));
    expect(flag.value).toBe(true);
    expect(flags.value).toEqual({ newFeature: true });
    app.unmount();
  });

  it("instances sharing one config object do not mutate each other", () => {
    const shared = {
      projectId: "proj_real",
      currentEnvironment: "production",
      environments: ["development", "production"],
      tests: { hero: { variants: ["a", "b"] } },
      flags: ["newFeature"],
      remoteConfig: { title: "String" as const },
      cookies: { disableByDefault: true },
    };
    const data = {
      ...initialData,
      tests: [{ name: "hero", weights: [1, 0] }],
    };
    const first = createAbby({
      abbyConfig: shared,
      initialData: data,
      initialVariants: { hero: "b" },
    });
    const second = createAbby({
      abbyConfig: shared,
      initialData: data,
      initialVariants: { hero: "b" },
    });
    expect(first.getABTestValue("hero")).toBe("b");
    expect(second.getABTestValue("hero")).toBe("b");

    first.__abby__.enableCookies();
    expect(first.getABTestValue("hero")).toBe("a");
    // The caller's config and the other instance are untouched.
    expect(shared.cookies.disableByDefault).toBe(true);
    expect(shared.tests.hero).toEqual({ variants: ["a", "b"] });
    expect(second.__abby__.getConfig().cookies?.disableByDefault).toBe(true);
    // With the persisted cookie gone, the second instance still serves
    // its in-memory seed instead of core's pick.
    clearCookies();
    expect(second.getABTestValue("hero")).toBe("b");
  });

  it("keeps an unseeded persisted variant empty until data loads", async () => {
    // No initialData/initialVariants: the server renders "", so client
    // setup must too, even with a persisted assignment. Once project
    // data is available the persisted variant shows (and wins over
    // core's own pick: weights [1, 0] would select "a").
    document.cookie = "__abby__ab__proj_real_hero=b; path=/";
    (window as any).__abby_data__ = {
      ...initialData,
      tests: [{ name: "hero", weights: [1, 0] }],
    };
    try {
      const abby = createAbby({ abbyConfig: config });
      expect(abby.getABTestValue("hero")).toBe("");
      expect(abby.getInitialVariants()).toEqual({});

      let result: any;
      const app = createApp(
        defineComponent({
          setup() {
            result = abby.useAbby("hero");
            return () => h("div");
          },
        })
      );
      app.use(abby);
      app.mount(document.createElement("div"));
      await nextTick();
      await nextTick();
      expect(result.variant.value).toBe("b");
      expect(abby.getABTestValue("hero")).toBe("b");
      app.unmount();
    } finally {
      delete (window as any).__abby_data__;
    }
  });

  it("shows an explicit initialVariants seed before data loads", () => {
    // The seed is the exception to the empty-until-loaded rule: it is
    // what the server rendered, so hydration must see it immediately.
    const abby = createAbby({
      abbyConfig: config,
      initialVariants: { hero: "b" },
    });
    expect(abby.getABTestValue("hero")).toBe("b");
    expect(document.cookie).toContain("__abby__ab__proj_real_hero=b");
  });

  it("recognizes an opt-out written with an encoded consent cookie name", () => {
    // Core's parseCookies URL-decodes names; the early consent read
    // must too, or adoption writes an assignment cookie before init()
    // applies the opt-out.
    document.cookie = "__abby__ab__proj_real_%24_abcc_%24=false; path=/";
    const abby = createAbby({
      abbyConfig: { ...config, cookies: {} },
      initialVariants: { hero: "b" },
    });
    expect(abby.getABTestValue("hero")).toBe("b");
    expect(document.cookie).not.toContain("__abby__ab__proj_real_hero=");
  });

  it("uses the last consent cookie, like core's parseCookies", () => {
    // The cookie jar presents the encoded name before the plain one,
    // so the plain cookie is the last match in document.cookie and
    // decides -- exactly what core's parseCookies would conclude.
    document.cookie = "__abby__ab__proj_real_$_abcc_$=false; path=/";
    document.cookie = "__abby__ab__proj_real_%24_abcc_%24=true; path=/";
    const optedOut = createAbby({
      abbyConfig: { ...config, cookies: {} },
      initialVariants: { hero: "b" },
    });
    expect(optedOut.getABTestValue("hero")).toBe("b");
    expect(document.cookie).not.toContain("__abby__ab__proj_real_hero=");

    clearCookies();
    document.cookie = "__abby__ab__proj_real_$_abcc_$=true; path=/";
    document.cookie = "__abby__ab__proj_real_%24_abcc_%24=false; path=/";
    const granted = createAbby({
      abbyConfig: { ...config, cookies: { disableByDefault: true } },
      initialVariants: { hero: "b" },
    });
    expect(granted.getABTestValue("hero")).toBe("b");
    expect(document.cookie).toContain("__abby__ab__proj_real_hero=b");
  });
});
