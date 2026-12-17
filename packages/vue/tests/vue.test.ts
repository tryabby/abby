// @vitest-environment jsdom
import {
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
} from "@tryabby/core";
import { renderToString } from "@vue/server-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { createApp, createSSRApp, defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";

const sdk = createAbby({
  projectId: "demo",
  currentEnvironment: "test",
  environments: ["test"],
  flags: ["paid"],
  tests: { cta: { variants: ["A", "B"] } },
  remoteConfig: { limit: "Number" },
  cookies: { disableByDefault: true },
});

const initialData: AbbyDataResponse = {
  tests: [{ name: "cta", weights: [0, 1] }],
  flags: [{ name: "paid", value: true }],
  remoteConfig: [{ name: "limit", value: 5 }],
};

function fixture(data?: AbbyDataResponse) {
  let client: ReturnType<typeof sdk.useAbbyClient>;
  const child = defineComponent({
    setup() {
      client = sdk.useAbbyClient();
      const { variant, onAct } = sdk.useAbby("cta", {
        A: "Start",
        B: "Commencer",
      });
      const flag = sdk.useFeatureFlag("paid");
      const limit = sdk.useRemoteConfig("limit");
      return () =>
        h(
          "button",
          { onClick: onAct },
          [
            variant.value ?? "...",
            String(flag.value),
            String(limit.value),
          ].join(" | ")
        );
    },
  });
  const root = defineComponent({
    setup: () => () =>
      h(sdk.AbbyProvider, { initialData: data }, () => h(child)),
  });
  return { root, getClient: () => client };
}

afterEach(() => {
  vi.restoreAllMocks();
});

it("hydrates without tracking on the server and reports raw variants after a refresh", async () => {
  const send = vi.spyOn(HttpService, "sendData").mockReturnValue(undefined);
  const get = vi
    .spyOn(HttpService, "getProjectData")
    .mockResolvedValue(initialData);
  const { root, getClient } = fixture(initialData);
  const el = document.createElement("div");
  el.innerHTML = await renderToString(createSSRApp(root));
  expect(el.textContent).toBe("... | true | 5");
  expect(send).not.toHaveBeenCalled();
  const app = createSSRApp(root);
  app.mount(el);
  await nextTick();
  expect(el.textContent).toBe("Commencer | true | 5");
  expect(get).not.toHaveBeenCalled();
  const client = getClient();
  client.updateFlag("paid", false);
  client.updateRemoteConfig("limit", 0);
  await nextTick();
  expect(el.textContent).toBe("Commencer | false | 0");
  el.querySelector("button")?.click();
  expect(send.mock.calls.map(([event]) => [event.type, event.data])).toEqual(
    [AbbyEventType.PING, AbbyEventType.ACT].map((type) => [
      type,
      { projectId: "demo", testName: "cta", selectedVariant: "B" },
    ])
  );
  app.unmount();
  client.init(initialData);
  await nextTick();
  expect(send).toHaveBeenCalledTimes(2);
});

it("loads data after mount when no snapshot is provided", async () => {
  const send = vi.spyOn(HttpService, "sendData").mockReturnValue(undefined);
  const get = vi
    .spyOn(HttpService, "getProjectData")
    .mockResolvedValue(initialData);
  const el = document.createElement("div");
  const app = createApp(fixture().root);
  app.mount(el);
  el.querySelector("button")?.click();
  expect(send).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(el.textContent).toBe("Commencer | true | 5"));
  expect(get).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
  app.unmount();
});

it("isolates simultaneous providers", async () => {
  vi.spyOn(HttpService, "sendData").mockReturnValue(undefined);
  const a = fixture(initialData);
  const b = fixture({
    ...initialData,
    tests: [{ name: "cta", weights: [1, 0] }],
  });
  const first = document.createElement("div");
  const second = document.createElement("div");
  const one = createApp(a.root);
  const two = createApp(b.root);
  one.mount(first);
  two.mount(second);
  a.getClient().updateFlag("paid", false);
  await nextTick();
  expect(first.textContent).toBe("Commencer | false | 5");
  expect(second.textContent).toBe("Start | true | 5");
  one.unmount();
  two.unmount();
});

it("explains a missing provider", () => {
  const app = createApp({
    setup() {
      sdk.useFeatureFlag("paid");
      return () => null;
    },
  });
  app.config.warnHandler = () => {};
  expect(() => app.mount(document.createElement("div"))).toThrow(
    "AbbyProvider"
  );
});

it("tracks a new selection once and ignores a repeat of the same snapshot", async () => {
  const send = vi.spyOn(HttpService, "sendData").mockReturnValue(undefined);
  const { root, getClient } = fixture(initialData);
  const el = document.createElement("div");
  const app = createApp(root);
  app.mount(el);
  await nextTick();
  getClient().init(initialData);
  await nextTick();
  getClient().init({
    ...initialData,
    tests: [{ name: "cta", weights: [1, 0] }],
  });
  await nextTick();
  expect(el.textContent).toBe("Start | true | 5");
  expect(
    send.mock.calls.map(([event]) => [event.type, event.data.selectedVariant])
  ).toEqual([
    [AbbyEventType.PING, "B"],
    [AbbyEventType.PING, "A"],
  ]);
  app.unmount();
});

it("uses the core fallback when the initial request returns no data", async () => {
  const send = vi.spyOn(HttpService, "sendData").mockReturnValue(undefined);
  vi.spyOn(HttpService, "getProjectData").mockResolvedValue(null);
  const el = document.createElement("div");
  const app = createApp(fixture().root);
  app.mount(el);
  expect(send).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(el.textContent).toMatch(/^Start \|/));
  expect(
    send.mock.calls.map(([event]) => [event.type, event.data.selectedVariant])
  ).toEqual([[AbbyEventType.PING, "A"]]);
  app.unmount();
});

it("maps and tracks an empty variant key", async () => {
  const send = vi.spyOn(HttpService, "sendData").mockReturnValue(undefined);
  const { AbbyProvider, useAbby } = createAbby({
    projectId: "empty-key",
    currentEnvironment: "test",
    environments: ["test"],
    tests: { cta: { variants: ["", "B"] } },
    cookies: { disableByDefault: true },
  });
  const child = defineComponent({
    setup() {
      const { variant, onAct } = useAbby("cta", { "": "Control", B: "Other" });
      return () => h("button", { onClick: onAct }, variant.value);
    },
  });
  const snapshot = {
    tests: [{ name: "cta", weights: [1, 0] }],
    flags: [],
    remoteConfig: [],
  };
  const app = createApp(() =>
    h(AbbyProvider, { initialData: snapshot }, () => h(child))
  );
  const el = document.createElement("div");
  app.mount(el);
  await nextTick();
  expect(el.textContent).toBe("Control");
  el.querySelector("button")?.click();
  expect(
    send.mock.calls.map(([event]) => [event.type, event.data.selectedVariant])
  ).toEqual([
    [AbbyEventType.PING, ""],
    [AbbyEventType.ACT, ""],
  ]);
  app.unmount();
});
