import { HttpService } from "@tryabby/core";
import { expect, it, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createAbby } from "../src";

it("isolates two concurrent requests using one plugin without sending events or fetching", async () => {
  const transport = vi
    .spyOn(HttpService, "sendData")
    .mockImplementation(() => undefined);
  const fetch = vi.fn();
  const tests = Object.freeze({
    banner: Object.freeze({ variants: ["A", "B"] as const }),
  });
  const plugin = createAbby({
    projectId: "example",
    currentEnvironment: "prod",
    environments: ["prod"],
    tests,
    flags: ["offer"],
    remoteConfig: { title: "String" },
    fetch,
    cookies: { disableByDefault: true },
  });
  const request = (title: string, enabled: boolean) => {
    const app = createSSRApp({
      async setup() {
        const flag = plugin.useFeatureFlag("offer");
        const setting = plugin.useRemoteConfig("title");
        const client = plugin.useAbbyClient();
        const { variant, onAct } = plugin.useAbby("banner");
        await Promise.resolve();
        onAct();
        return () =>
          h(
            "p",
            [
              setting.value,
              String(flag.value),
              client.getTestVariant("banner"),
              variant.value ?? "pending",
            ].join(" ")
          );
      },
    });
    app.use(plugin, {
      initialData: {
        tests: [{ name: "banner", weights: enabled ? [0, 1] : [1, 0] }],
        flags: [{ name: "offer", value: enabled }],
        remoteConfig: [{ name: "title", value: title }],
      },
    });
    return renderToString(app);
  };
  try {
    const results = await Promise.all([
      request("One", true),
      request("Two", false),
    ]);
    expect(results).toEqual([
      "<p>One true B pending</p>",
      "<p>Two false A pending</p>",
    ]);
    expect(transport).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    transport.mockRestore();
  }
});
