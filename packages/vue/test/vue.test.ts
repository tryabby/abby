// @vitest-environment jsdom
import {
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
  getABStorageKey,
} from "@tryabby/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  type App,
  KeepAlive,
  Suspense,
  createApp,
  h,
  nextTick,
  ref,
} from "vue";
import { createAbby } from "../src";

const data: AbbyDataResponse = {
  tests: [{ name: "banner", weights: [1, 0] }],
  flags: [{ name: "offer", value: false }],
  remoteConfig: [
    { name: "amount", value: 0 },
    { name: "title", value: "Hello" },
  ],
};
function makePlugin(fetch = vi.fn(), disableByDefault = false) {
  return createAbby({
    projectId: "example",
    apiUrl: "https://example.invalid/",
    currentEnvironment: "prod",
    environments: ["prod"],
    tests: { banner: { variants: ["A", "B"] } },
    flags: ["offer"],
    remoteConfig: { amount: "Number", title: "String" },
    fetch,
    cookies: { disableByDefault },
  });
}
const target = document.createElement("div");
const events = vi.fn<typeof HttpService.sendData>();
const cookieName = getABStorageKey("example", "banner");
let app: App | undefined;
beforeEach(() => {
  vi.spyOn(HttpService, "sendData").mockImplementation(events);
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  vi.restoreAllMocks();
  events.mockClear();
  document.cookie = `${cookieName}=; Path=/; Max-Age=0`;
});

it("keeps the remaining consumer live without duplicating an impression", async () => {
  const fetch = vi.fn();
  const plugin = makePlugin(fetch);
  let client!: ReturnType<typeof plugin.useAbbyClient>;
  const both = ref(true);
  const Child = {
    setup() {
      const { variant, onAct } = plugin.useAbby("banner");
      const offer = plugin.useFeatureFlag("offer");
      const amount = plugin.useRemoteConfig("amount");
      return () =>
        h(
          "button",
          { onClick: onAct },
          [variant.value, offer.value, amount.value].join("/")
        );
    },
  };
  app = createApp({
    setup() {
      client = plugin.useAbbyClient();
      return () => h("main", [both.value ? h(Child) : null, h(Child)]);
    },
  });
  app.use(plugin, { initialData: data });
  app.mount(target);
  await nextTick();
  expect(target.textContent).toBe("A/false/0A/false/0");
  expect(fetch).not.toHaveBeenCalled();
  expect(events).toHaveBeenCalledTimes(1);
  both.value = false;
  await nextTick();
  client.updateFlag("offer", true);
  client.updateRemoteConfig("amount", 42);
  await nextTick();
  expect(target.textContent).toBe("A/true/42");
  expect(events).toHaveBeenCalledTimes(1);
  client.updateLocalVariant("banner", "B");
  const button = target.querySelector("button");
  button?.click(); // Vue has not flushed the new variant to the DOM yet.
  await nextTick();
  expect(target.textContent).toBe("B/true/42");
  button?.click();
  const event = (type: AbbyEventType, selectedVariant: string) => ({
    type,
    url: "https://example.invalid/",
    data: { projectId: "example", testName: "banner", selectedVariant },
  });
  expect(events.mock.calls.map(([value]) => value)).toEqual([
    event(AbbyEventType.PING, "A"),
    event(AbbyEventType.ACT, "A"),
    event(AbbyEventType.PING, "B"),
    event(AbbyEventType.ACT, "B"),
  ]);
});

it("only tracks a cached page when it is active", async () => {
  const plugin = makePlugin();
  const show = ref(true);
  let client!: ReturnType<typeof plugin.useAbbyClient>;
  let act!: () => void;
  let readVariant!: () => "A" | "B" | undefined;
  const setup = vi.fn(() => {
    const { variant, onAct } = plugin.useAbby("banner");
    act = onAct;
    readVariant = () => variant.value;
    return () => h("button", { onClick: onAct }, variant.value);
  });
  const Page = { setup };
  app = createApp({
    setup() {
      client = plugin.useAbbyClient();
      return () =>
        h(KeepAlive, null, { default: () => (show.value ? h(Page) : null) });
    },
  });
  app.use(plugin, { initialData: data });
  app.mount(target);
  await nextTick();
  expect(target.textContent).toBe("A");
  act();
  show.value = false;
  await nextTick();
  expect(readVariant()).toBe("A");
  client.updateLocalVariant("banner", "B");
  await nextTick();
  expect(readVariant()).toBe("B");
  act();
  expect(target.textContent).toBe("");
  expect(events).toHaveBeenCalledTimes(2);

  show.value = true;
  await nextTick();
  expect(setup).toHaveBeenCalledOnce();
  expect(target.textContent).toBe("B");
  act();
  expect(
    events.mock.calls.map(([event]) => [event.type, event.data.selectedVariant])
  ).toEqual([
    [AbbyEventType.PING, "A"],
    [AbbyEventType.ACT, "A"],
    [AbbyEventType.PING, "B"],
    [AbbyEventType.ACT, "B"],
  ]);
});

it("defers tracking a child mounted inside a hidden cached page", async () => {
  const plugin = makePlugin();
  const show = ref(true);
  let client!: ReturnType<typeof plugin.useAbbyClient>;
  let child!: ReturnType<typeof plugin.useAbby<"banner">>;
  const Child = {
    setup() {
      child = plugin.useAbby("banner");
      return () => h("button", child.variant.value);
    },
  };
  const Page = {
    setup() {
      const { variant } = plugin.useAbby("banner");
      return () => (variant.value === "B" ? h(Child) : h("p", variant.value));
    },
  };
  app = createApp({
    setup() {
      client = plugin.useAbbyClient();
      return () =>
        h(KeepAlive, null, { default: () => (show.value ? h(Page) : null) });
    },
  });
  app.use(plugin, { initialData: data });
  app.mount(target);
  await nextTick();
  expect(target.textContent).toBe("A");
  show.value = false;
  await nextTick();
  client.updateLocalVariant("banner", "B");
  await nextTick();
  expect(child.variant.value).toBe("B");
  child.onAct();
  expect(events).toHaveBeenCalledOnce();

  show.value = true;
  await nextTick();
  expect(target.querySelector("button")?.textContent).toBe("B");
  child.onAct();
  expect(
    events.mock.calls.map(([event]) => [event.type, event.data.selectedVariant])
  ).toEqual([
    [AbbyEventType.PING, "A"],
    [AbbyEventType.PING, "B"],
    [AbbyEventType.ACT, "B"],
  ]);
});

it("keeps a shared exposure until the last active consumer leaves", async () => {
  const plugin = makePlugin();
  const show = ref(true);
  const peer = ref(true);
  const Page = {
    setup() {
      const { variant } = plugin.useAbby("banner");
      return () => h("b", variant.value);
    },
  };
  app = createApp({
    render: () =>
      h("main", [
        h(KeepAlive, null, { default: () => (show.value ? h(Page) : null) }),
        h(KeepAlive, null, { default: () => (peer.value ? h(Page) : null) }),
      ]),
  });
  app.use(plugin, { initialData: data });
  app.mount(target);
  await nextTick();
  show.value = false;
  await nextTick();
  show.value = true;
  await nextTick();
  expect(target.textContent).toBe("AA");
  expect(events).toHaveBeenCalledOnce();
  show.value = false;
  peer.value = false;
  await nextTick();
  show.value = true;
  await nextTick();
  expect(target.textContent).toBe("A");
  expect(events).toHaveBeenCalledTimes(2);

  // Replace every visible consumer in a single render, in either order.
  for (const first of [false, true]) {
    show.value = first;
    peer.value = !first;
    await nextTick();
    expect(target.textContent).toBe("A");
  }
  expect(events).toHaveBeenCalledTimes(4);
});

it("renders and tracks a setup override of the initial assignment", async () => {
  const fetch = vi.fn();
  const plugin = makePlugin(fetch);
  app = createApp({
    setup() {
      const { variant, onAct } = plugin.useAbby("banner");
      plugin.useAbbyClient().updateLocalVariant("banner", "B");
      return () => h("button", { onClick: onAct }, variant.value);
    },
  });
  app.use(plugin, { initialData: data });
  app.mount(target);
  await nextTick();
  expect(target.textContent).toBe("B");
  target.querySelector("button")?.click();
  expect(
    events.mock.calls.map(([event]) => [event.type, event.data.selectedVariant])
  ).toEqual([
    [AbbyEventType.PING, "B"],
    [AbbyEventType.ACT, "B"],
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it("retains falsy lookup values and clears the last exposure on a remount", async () => {
  const plugin = makePlugin();
  const show = ref(true);
  let act!: () => void;
  const child = {
    setup() {
      const { variant, onAct } = plugin.useAbby("banner", { A: 0, B: 1 });
      act = onAct;
      onAct();
      return () => h("p", String(variant.value));
    },
  };
  app = createApp({ setup: () => () => (show.value ? h(child) : null) });
  app.use(plugin, { initialData: data });
  app.mount(target);
  await nextTick();
  expect(target.textContent).toBe("0");
  show.value = false;
  await nextTick();
  act();
  expect(events).toHaveBeenCalledTimes(1);
  show.value = true;
  await nextTick();
  expect(events).toHaveBeenCalledTimes(2);
});

it("shares one fetch and waits for server weights instead of persisting a guess", async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify(data)));
  const plugin = makePlugin(fetch);
  app = createApp({
    setup() {
      const { variant } = plugin.useAbby("banner");
      const title = plugin.useRemoteConfig("title");
      return () => h("p", [variant.value ?? "pending", title.value].join("-"));
    },
  });
  app.use(plugin);
  app.mount(target);
  expect(target.textContent).toContain("pending");
  expect(document.cookie).toBe("");
  await vi.waitFor(() => expect(target.textContent).toBe("A-Hello"));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(document.cookie).toContain(`${cookieName}=A`);
  expect(events).toHaveBeenCalledTimes(1);
});

it("falls back to core defaults if the request fails", async () => {
  const plugin = makePlugin(
    vi.fn(async () => new Response("", { status: 503 })),
    true
  );
  app = createApp({
    setup() {
      const { variant } = plugin.useAbby("banner");
      const amount = plugin.useRemoteConfig("amount");
      return () => h("p", `${String(variant.value)}/${amount.value}`);
    },
  });
  app.use(plugin);
  app.mount(target);
  await vi.waitFor(() => expect(target.textContent).toBe("A/0"));
  expect(document.cookie).toBe("");
});

it("does not read a saved assignment when cookies are disabled", async () => {
  document.cookie = `${cookieName}=B; Path=/`;
  const plugin = makePlugin(vi.fn(), true);
  app = createApp({
    setup() {
      const { variant } = plugin.useAbby("banner");
      return () => h("p", variant.value);
    },
  });
  app.use(plugin, { initialData: data });
  app.mount(target);
  await nextTick();
  expect(target.textContent).toBe("A");
  expect(document.cookie).toBe(`${cookieName}=B`);
});

it("unsubscribes when the app unmounts during a request", async () => {
  let finish!: (result: Response) => void;
  const response = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const plugin = makePlugin(vi.fn(() => response));
  const stop = vi.fn();
  app = createApp({
    setup() {
      const client = plugin.useAbbyClient();
      const subscribe = client.subscribe.bind(client);
      vi.spyOn(client, "subscribe").mockImplementation((cb) => {
        const unsubscribe = subscribe(cb);
        return () => {
          stop();
          unsubscribe();
        };
      });
      const { variant } = plugin.useAbby("banner");
      return () => h("p", variant.value);
    },
  });
  app.use(plugin);
  app.mount(target);
  app.unmount();
  app = undefined;
  finish(new Response(JSON.stringify(data)));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(stop).toHaveBeenCalledOnce();
  expect(events).not.toHaveBeenCalled();
  expect(document.cookie).toBe("");
});

it("ignores late cookie writes when unmounted during async setup", async () => {
  let finish!: (result: Response) => void;
  const response = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const fetch = vi.fn(() => response);
  const plugin = makePlugin(fetch);
  let request!: Promise<unknown>;
  const Child = {
    async setup() {
      request = plugin.useAbbyClient().loadProjectData();
      await request;
      return () => null;
    },
  };
  app = createApp({
    render: () => h(Suspense, null, { default: () => h(Child) }),
  });
  app.use(plugin);
  app.mount(target);
  expect(fetch).toHaveBeenCalledOnce();
  app.unmount();
  app = undefined;
  finish(new Response(JSON.stringify(data)));
  await request;
  expect(document.cookie).toBe("");
});

it("reports a missing installation in setup", () => {
  const plugin = makePlugin();
  const missing = createApp({
    setup() {
      plugin.useFeatureFlag("offer");
      return () => null;
    },
  });
  missing.config.warnHandler = () => {};
  expect(() => missing.mount(target)).toThrow("app.use(abby)");
});
it("hydrates the server placeholder and resolves a saved variant only after mount", async () => {
  const { createSSRApp } = await import("vue");
  const { renderToString } = await import("vue/server-renderer");
  const fetch = vi.fn();
  const plugin = makePlugin(fetch);
  const Page = {
    setup() {
      const { variant } = plugin.useAbby("banner", { A: "first", B: "second" });
      const setting = plugin.useRemoteConfig("title");
      return () =>
        h("p", [setting.value, variant.value ?? "pending"].join(" "));
    },
  };
  const makeApp = () => createSSRApp(Page).use(plugin, { initialData: data });
  target.innerHTML = await renderToString(makeApp());
  expect(target.innerHTML).toBe("<p>Hello pending</p>");
  const original = target.firstChild;
  document.cookie = `${cookieName}=B; Path=/`;
  app = makeApp();
  const warnings = vi.fn();
  app.config.warnHandler = warnings;
  app.mount(target);
  expect(target.firstChild).toBe(original);
  await nextTick();
  expect(target.innerHTML).toBe("<p>Hello second</p>");
  expect(warnings).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(events).toHaveBeenCalledTimes(1);
  expect(events.mock.calls[0][0].data.selectedVariant).toBe("B");
});
