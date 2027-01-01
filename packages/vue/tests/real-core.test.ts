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
});
