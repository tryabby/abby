import { AbbyEventType, HttpService } from "@tryabby/core";
import { afterEach, expect, expectTypeOf, test, vi } from "vitest";
import { type ComputedRef, effectScope, nextTick } from "vue";
import { createAbby } from "../src";

function fixture() {
  const api = createAbby({
    projectId: "project",
    currentEnvironment: "test",
    environments: ["test"],
    flags: ["beta"],
    remoteConfig: { limit: "Number", title: "String" },
    tests: { copy: { variants: ["A", "B"] } },
  });
  api.abby.init({
    tests: [{ name: "copy", weights: [1, 0] }],
    flags: [{ name: "beta", value: false }],
    remoteConfig: [
      { name: "limit", value: 0 },
      { name: "title", value: "Hello" },
    ],
  });
  return api;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("two consumers update independently and release subscriptions on scope disposal", () => {
  const { abby, useFeatureFlag, useRemoteConfig } = fixture();
  const a = effectScope();
  const b = effectScope();
  const one = a.run(() => useFeatureFlag("beta"));
  const two = b.run(() => useFeatureFlag("beta"));
  const count = b.run(() => useRemoteConfig("limit"));
  expect(one?.value).toBe(false);
  expect(count?.value).toBe(0);
  abby.init({
    tests: [],
    flags: [{ name: "beta", value: true }],
    remoteConfig: [{ name: "limit", value: 12 }],
  });
  expect(one?.value).toBe(true);
  expect(two?.value).toBe(true);
  expect(count?.value).toBe(12);
  a.stop();
  abby.updateFlag("beta", false);
  expect(one?.value).toBe(true);
  expect(two?.value).toBe(false);
  b.stop();
  abby.updateRemoteConfig("limit", 5);
  expect(count?.value).toBe(12);
});

test("ping on exposure and send the current raw variant on each action", async () => {
  vi.stubEnv("NODE_ENV", "development");
  const send = vi.spyOn(HttpService, "sendData").mockReturnValue(undefined);
  const { abby, useAbby } = fixture();
  const scope = effectScope();
  const copy = scope.run(() => useAbby("copy", { A: "Try", B: "Buy" }));
  expect(copy?.variant.value).toBe("Try");
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ type: AbbyEventType.PING })
  );
  abby.updateLocalVariant("copy", "B");
  await nextTick();
  expect(copy?.variant.value).toBe("Buy");
  abby.updateFlag("beta", true);
  await nextTick();
  expect(send).toHaveBeenCalledTimes(2);
  await copy?.onAct();
  expect(send).toHaveBeenCalledTimes(3);
  expect(send).toHaveBeenLastCalledWith({
    type: AbbyEventType.ACT,
    url: undefined,
    data: { projectId: "project", testName: "copy", selectedVariant: "B" },
  });
  scope.stop();
  abby.updateLocalVariant("copy", "A");
  await nextTick();
  expect(send).toHaveBeenCalledTimes(3);
});

test("a new scope keeps its app's assignment, without sharing it with another app", () => {
  const a = fixture();
  const b = fixture();
  const first = effectScope();
  const second = effectScope();
  const original = first.run(() => a.useAbby("copy"));
  expect(original?.variant.value).toBe("A");
  first.stop();
  const updated = {
    tests: [{ name: "copy", weights: [0, 1] }],
    flags: [],
    remoteConfig: [],
  };
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  a.abby.init(updated);
  const other = createAbby({
    projectId: "other",
    environments: ["test"],
    currentEnvironment: "test",
    tests: { copy: { variants: ["A", "B"] } },
  });
  other.abby.init(updated);
  expect(second.run(() => a.useAbby("copy").variant.value)).toBe("A");
  expect(second.run(() => other.useAbby("copy").variant.value)).toBe("B");
  a.abby.updateFlag("beta", true);
  expect(second.run(() => b.useFeatureFlag("beta").value)).toBe(false);
  second.stop();
});

test("reject use outside a Vue scope before subscribing", () => {
  const { abby, useFeatureFlag } = fixture();
  const subscribe = vi.spyOn(abby, "subscribe");
  expect(() => useFeatureFlag("beta")).toThrow(/scope/);
  expect(subscribe).not.toHaveBeenCalled();
});

test("infer keys, remote value types and variant literals", () => {
  const api = fixture();
  const scope = effectScope();
  scope.run(() => {
    expectTypeOf(api.useFeatureFlag("beta")).toEqualTypeOf<
      ComputedRef<boolean>
    >();
    expectTypeOf(api.useRemoteConfig("limit")).toEqualTypeOf<
      ComputedRef<number>
    >();
    expectTypeOf(api.useRemoteConfig("title")).toEqualTypeOf<
      ComputedRef<string>
    >();
    expectTypeOf(api.useAbby("copy").variant).toEqualTypeOf<
      ComputedRef<"A" | "B">
    >();
    expectTypeOf(api.useAbby("copy", { A: 1, B: 2 }).variant).toEqualTypeOf<
      ComputedRef<1 | 2>
    >();
  });
  scope.stop();
  // Type-only calls are checked by tsc, never run by Vitest.
  const invalid = () => {
    // @ts-expect-error unknown flag
    api.useFeatureFlag("missing");
    // @ts-expect-error unknown remote key
    api.useRemoteConfig("beta");
    // @ts-expect-error unknown experiment
    api.useAbby("missing");
    // @ts-expect-error incomplete variant map
    api.useAbby("copy", { A: 1 });
  };
  expectTypeOf(invalid).toBeFunction();
});

test("preserve user schema keys and value types", () => {
  const { abby } = createAbby({
    projectId: "project",
    currentEnvironment: "test",
    environments: ["test"],
    user: { name: { type: "string" } },
  });
  abby.updateUserProperties({ name: "Ada" });
  const invalid = () => {
    // @ts-expect-error name must be a string
    abby.updateUserProperties({ name: 123 });
    // @ts-expect-error unknown user property
    abby.updateUserProperties({ unknown: "Ada" });
  };
  expectTypeOf(invalid).toBeFunction();
});

test("missing keys use type defaults and recover without blocking later listeners", () => {
  const { abby, useRemoteConfig, useFeatureFlag } = createAbby({
    projectId: "project",
    currentEnvironment: "test",
    environments: ["test"],
    flags: ["beta"],
    remoteConfig: { days: "Number", title: "String", data: "JSON" },
  });
  const empty = { tests: [], flags: [], remoteConfig: [] };
  abby.init(empty);
  const scope = effectScope();
  scope.run(() => {
    const days = useRemoteConfig("days");
    const flag = useFeatureFlag("beta");
    expect(days.value).toBe(0);
    expect(useRemoteConfig("title").value).toBe("");
    expect(useRemoteConfig("data").value).toEqual({});
    const loaded = {
      tests: [],
      flags: [{ name: "beta", value: true }],
      remoteConfig: [{ name: "days", value: 7 }],
    };
    abby.init(loaded);
    expect(days.value).toBe(7);
    expect(flag.value).toBe(true);
    abby.init(empty);
    expect(days.value).toBe(0);
    expect(flag.value).toBe(false);
    abby.init(loaded);
    expect(days.value).toBe(7);
  });
  scope.stop();
});

test("key fallbacks take precedence over configured type defaults", () => {
  const { abby, useRemoteConfig } = createAbby({
    projectId: "project",
    currentEnvironment: "test",
    environments: ["test"],
    remoteConfig: { days: "Number", count: "Number" },
    settings: {
      remoteConfig: {
        defaultValues: { Number: 4 },
        fallbackValues: { count: 0 },
      },
    },
  });
  abby.init({ tests: [], flags: [], remoteConfig: [] });
  const scope = effectScope();
  scope.run(() => {
    expect(useRemoteConfig("days").value).toBe(4);
    expect(useRemoteConfig("count").value).toBe(0);
  });
  scope.stop();
});
