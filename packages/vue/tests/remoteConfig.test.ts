import { createAbby } from "../src";
import { mountInProvider } from "./utils";

describe("useRemoteConfig", () => {
  it("returns the default value before the data was fetched and the server value afterwards", async () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: { remoteConfig1: "String" },
    });

    const { result } = mountInProvider(AbbyProvider, () =>
      useRemoteConfig("remoteConfig1")
    );

    expect(result.value).toEqual("");
    await vi.waitFor(() => expect(result.value).toEqual("FooBar"));
  });

  it("uses the default value of the remote config type", () => {
    const { AbbyProvider, useRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: { str: "String", num: "Number", json: "JSON" },
    });

    const { result } = mountInProvider(AbbyProvider, () => ({
      str: useRemoteConfig("str"),
      num: useRemoteConfig("num"),
      json: useRemoteConfig("json"),
    }));

    expect(result.str.value).toEqual("");
    expect(result.num.value).toEqual(0);
    expect(result.json.value).toEqual({});
  });

  it("returns all variables with useRemoteConfigVariables", async () => {
    const { AbbyProvider, useRemoteConfigVariables } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: { remoteConfig1: "String" },
    });

    const { result } = mountInProvider(AbbyProvider, () =>
      useRemoteConfigVariables()
    );

    await vi.waitFor(() =>
      expect(result.value).toEqual([{ name: "remoteConfig1", value: "FooBar" }])
    );
  });

  it("gets the value using a function", () => {
    const { getRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      remoteConfig: { remoteConfig1: "String" },
    });

    expect(getRemoteConfig("remoteConfig1")).toEqual("");
  });
});
