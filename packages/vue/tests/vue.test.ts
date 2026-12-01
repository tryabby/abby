// @vitest-environment jsdom
import { AbbyEventType, HttpService, type AbbyDataResponse } from "@tryabby/core";
import { createApp, defineComponent, h, nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAbby } from "../src";

const config = {
  projectId: "vue-test", currentEnvironment: "test", environments: ["test"],
  flags: ["showBanner"] as ("showBanner")[],
  remoteConfig: { caption: "String" } as const,
  tests: { color: { variants: ["blue", "green"] as const } },
  cookies: { disableByDefault: true },
};
const data = (caption: string, enabled: boolean): AbbyDataResponse => ({
  tests: [{ name: "color", weights: [0, 1] }],
  flags: [{ name: "showBanner", value: enabled }],
  remoteConfig: [{ name: "caption", value: caption }],
});

afterEach(() => { vi.restoreAllMocks(); });

describe("Vue plugin", () => {
  it("isolates installations and tracks the chosen variant for an action", async () => {
    const events = vi.spyOn(HttpService, "sendData").mockImplementation(() => undefined);
    const abby = createAbby(config);
    function mount(caption: string, flag: boolean) {
      const host = document.createElement("div");
      const app = createApp(defineComponent({ setup() {
        const { variant, onAct } = abby.useAbby("color", { blue: "B", green: "G" });
        const enabled = abby.useFeatureFlag("showBanner");
        const text = abby.useRemoteConfig("caption");
        return () => h("button", { onClick: onAct }, [text.value, String(enabled.value), variant.value].join("/"));
      }}));
      app.use(abby, data(caption, flag));
      app.mount(host);
      return { host, app };
    }
    const a = mount("First", true);
    const b = mount("Second", false);
    await nextTick();
    expect(a.host.textContent).toBe("First/true/G");
    expect(b.host.textContent).toBe("Second/false/G");
    a.host.querySelector("button")!.click();
    expect(events.mock.lastCall?.[0]).toMatchObject({
      type: AbbyEventType.ACT, data: { projectId: "vue-test", selectedVariant: "green", testName: "color" },
    });
    a.app.unmount();
    b.app.unmount();
  });

  it("updates a mounted component after the project data arrives", async () => {
    let release!: (value: AbbyDataResponse) => void;
    const response = new Promise<AbbyDataResponse>(resolve => { release = resolve; });
    vi.spyOn(HttpService, "getProjectData").mockReturnValue(response);
    const abby = createAbby(config);
    const app = createApp(defineComponent({ setup() {
      const flag = abby.useFeatureFlag("showBanner");
      return () => h("p", String(flag.value));
    }}));
    const host = document.createElement("div");
    app.use(abby);
    app.mount(host);
    expect(host.textContent).toBe("false");
    release(data("Ready", true));
    await vi.waitFor(() => expect(host.textContent).toBe("true"));
    app.unmount();
  });
});
