import Cookie from "js-cookie";
import { createAbby } from "../src";
import { withSetup } from "./utils";

describe("useRemoteConfig", () => {
  it("returns the default value before the data is loaded", () => {
    const { AbbyPlugin, useRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: { remoteConfig1: "String", count: "Number" },
    });

    const { result } = withSetup(
      () => ({
        str: useRemoteConfig("remoteConfig1"),
        num: useRemoteConfig("count"),
      }),
      AbbyPlugin
    );
    expect(result.str.value).toBe("");
    expect(result.num.value).toBe(0);
  });

  it("updates reactively once the project data was fetched", async () => {
    const { AbbyPlugin, useRemoteConfig, useRemoteConfigVariables } =
      createAbby({
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        remoteConfig: { remoteConfig1: "String" },
      });

    const { result } = withSetup(
      () => ({
        value: useRemoteConfig("remoteConfig1"),
        all: useRemoteConfigVariables(),
      }),
      AbbyPlugin
    );

    await vi.waitFor(() => expect(result.value.value).toBe("FooBar"));
    expect(result.all.value).toEqual([
      { name: "remoteConfig1", value: "FooBar" },
    ]);
  });
});

it("uses the configured fallback when a remote config is omitted", () => {
  const { AbbyPlugin, useRemoteConfig } = createAbby({
    environments: [""],
    currentEnvironment: "",
    projectId: "123",
    remoteConfig: { buttonText: "String" },
    settings: {
      remoteConfig: {
        fallbackValues: { buttonText: "Buy now" },
      },
    },
  });

  const { result } = withSetup(
    () => useRemoteConfig("buttonText"),
    AbbyPlugin,
    {
      initialData: {
        tests: [],
        flags: [],
        remoteConfig: [],
      },
    }
  );
  expect(result.value).toBe("Buy now");
});

it("uses the type default when a remote config is omitted without a fallback", () => {
  const { AbbyPlugin, useRemoteConfig } = createAbby({
    environments: [""],
    currentEnvironment: "",
    projectId: "123",
    remoteConfig: { buttonText: "String", count: "Number" },
  });

  const { result } = withSetup(
    () => ({
      str: useRemoteConfig("buttonText"),
      num: useRemoteConfig("count"),
    }),
    AbbyPlugin,
    {
      initialData: {
        tests: [],
        flags: [],
        remoteConfig: [],
      },
    }
  );
  expect(result.str.value).toBe("");
  expect(result.num.value).toBe(0);
});

describe("remote config override precedence for omitted entries", () => {
  const initialData = { tests: [], flags: [], remoteConfig: [] };

  afterEach(() => {
    vi.unstubAllEnvs();
    // devtools overrides are persisted in development; don't leak them
    for (const name of Object.keys(Cookie.get())) Cookie.remove(name);
    localStorage.clear();
  });

  it("prefers a local override over devOverrides and fallbackValues", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { AbbyPlugin, useRemoteConfig, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "precedence-1",
      remoteConfig: { buttonText: "String" },
      settings: {
        remoteConfig: {
          devOverrides: { buttonText: "Preview" },
          fallbackValues: { buttonText: "Buy now" },
        },
      },
    });

    const { result } = withSetup(
      () => useRemoteConfig("buttonText"),
      AbbyPlugin,
      { initialData }
    );
    expect(result.value).toBe("Preview");

    __abby__.updateRemoteConfig("buttonText", "Local");
    expect(result.value).toBe("Local");
  });

  it("uses devOverrides before fallbackValues in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { AbbyPlugin, useRemoteConfig, getRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "precedence-2",
      remoteConfig: { buttonText: "String" },
      settings: {
        remoteConfig: {
          devOverrides: { buttonText: "Preview" },
          fallbackValues: { buttonText: "Buy now" },
        },
      },
    });

    const { result } = withSetup(
      () => useRemoteConfig("buttonText"),
      AbbyPlugin,
      { initialData }
    );
    expect(result.value).toBe("Preview");
    expect(getRemoteConfig("buttonText")).toBe("Preview");
  });

  it("falls back to the type default when nothing is configured", () => {
    const { AbbyPlugin, useRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "precedence-3",
      remoteConfig: { count: "Number" },
    });

    const { result } = withSetup(() => useRemoteConfig("count"), AbbyPlugin, {
      initialData,
    });
    expect(result.value).toBe(0);
  });
  it("uses the configured default when a fallback property is undefined", () => {
    const { AbbyPlugin, useRemoteConfig, getRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "undefined-fallback-default",
      remoteConfig: { count: "Number" },
      settings: {
        remoteConfig: {
          fallbackValues: { count: undefined },
          defaultValues: { Number: 5 },
        },
      },
    });

    const { result } = withSetup(() => useRemoteConfig("count"), AbbyPlugin, {
      initialData,
    });
    expect(result.value).toBe(5);
    expect(getRemoteConfig("count")).toBe(5);
  });

  it("uses the type default when a fallback property is undefined and no default is set", () => {
    const { AbbyPlugin, useRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "undefined-fallback-type",
      remoteConfig: { count: "Number" },
      settings: {
        remoteConfig: {
          fallbackValues: { count: undefined },
        },
      },
    });

    const { result } = withSetup(() => useRemoteConfig("count"), AbbyPlugin, {
      initialData,
    });
    expect(result.value).toBe(0);
  });

  it("preserves a defined fallback of 0", () => {
    const { AbbyPlugin, useRemoteConfig, getRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "zero-fallback",
      remoteConfig: { count: "Number" },
      settings: {
        remoteConfig: {
          fallbackValues: { count: 0 },
          defaultValues: { Number: 5 },
        },
      },
    });

    const { result } = withSetup(() => useRemoteConfig("count"), AbbyPlugin, {
      initialData,
    });
    expect(result.value).toBe(0);
    expect(getRemoteConfig("count")).toBe(0);
  });
});
