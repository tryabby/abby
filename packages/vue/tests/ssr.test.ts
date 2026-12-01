// @vitest-environment node
import { HttpService } from "@tryabby/core";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { expect, it, vi } from "vitest";
import { createAbby } from "../src";

it("renders preloaded flags independently across SSR requests without fetching or tracking", async () => {
  const fetch = vi.spyOn(HttpService, "getProjectData");
  const track = vi.spyOn(HttpService, "sendData");
  try {
    const abby = createAbby({ projectId: "ssr", environments: ["test"], currentEnvironment: "test",
      flags: ["enabled"], tests: { layout: { variants: ["first", "second"] } } });
    function render(enabled: boolean) {
      const app = createSSRApp({ setup() {
        const flag = abby.useFeatureFlag("enabled");
        const { variant } = abby.useAbby("layout");
        return () => h("p", String(flag.value) + "/" + variant.value);
      }});
      app.use(abby, { tests: [], flags: [{ name: "enabled", value: enabled }], remoteConfig: [] });
      return renderToString(app);
    }
    expect(await Promise.all([render(true), render(false)])).toEqual(["<p>true/first</p>", "<p>false/first</p>"]);
    expect(fetch).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); track.mockRestore(); }
});
