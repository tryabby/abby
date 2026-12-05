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
