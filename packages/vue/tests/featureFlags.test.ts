import { flushPromises } from "@vue/test-utils";
import { createAbby } from "../src";
import { mountInProvider } from "./utils";

describe("useFeatureFlag", () => {
  it("returns the flags fetched from the server", async () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const { result: flag1 } = mountInProvider(AbbyProvider, () =>
      useFeatureFlag("flag1")
    );
    const { result: flag2 } = mountInProvider(AbbyProvider, () =>
      useFeatureFlag("flag2")
    );

    await vi.waitFor(() => expect(flag1.value).toEqual(true));
    expect(flag2.value).toEqual(false);
  });

  it("respects the default value", () => {
    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1", "flag2"],
      currentEnvironment: "a",
    });

    const { result } = mountInProvider(AbbyProvider, () =>
      useFeatureFlag("flag1")
    );
    expect(result.value).toEqual(false);
  });

  it("uses the devOverrides", async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";

    const { AbbyProvider, useFeatureFlag } = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1", "flag2"],
      currentEnvironment: "a",
      settings: { flags: { devOverrides: { flag1: false, flag2: true } } },
    });

    const { result: flag1 } = mountInProvider(AbbyProvider, () =>
      useFeatureFlag("flag1")
    );
    const { result: flag2 } = mountInProvider(AbbyProvider, () =>
      useFeatureFlag("flag2")
    );

    await flushPromises();
    // stays as configured and isn't overwritten by the fetch
    expect(flag1.value).toEqual(false);
    expect(flag2.value).toEqual(true);

    process.env.NODE_ENV = env;
  });

  it("returns all flags with useFeatureFlags", async () => {
    const { AbbyProvider, useFeatureFlags } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const { result } = mountInProvider(AbbyProvider, () => useFeatureFlags());

    await vi.waitFor(() =>
      expect(result.value).toEqual([
        { name: "flag1", value: true },
        { name: "flag2", value: false },
      ])
    );
  });

  it("gets the stored value using a function", async () => {
    const { getFeatureFlagValue } = createAbby({
      environments: [],
      projectId: "123",
      flags: ["flag1", "flag2"],
      currentEnvironment: "a",
    });

    expect(getFeatureFlagValue("flag2")).toEqual(false);
  });
});
