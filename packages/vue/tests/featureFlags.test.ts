import { flushPromises } from "@vue/test-utils";
import { createAbby } from "../src";
import { withSetup } from "./utils";

describe("useFeatureFlag", () => {
  it("returns the default value before the data is loaded", () => {
    const { AbbyPlugin, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const { result } = withSetup(() => useFeatureFlag("flag1"), AbbyPlugin);
    expect(result.value).toBe(false);
  });

  it("updates reactively once the project data was fetched", async () => {
    const { AbbyPlugin, useFeatureFlag, useFeatureFlags } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const { result } = withSetup(
      () => ({ flag1: useFeatureFlag("flag1"), all: useFeatureFlags() }),
      AbbyPlugin
    );

    await vi.waitFor(() => expect(result.flag1.value).toBe(true));
    expect(result.all.value).toEqual([
      { name: "flag1", value: true },
      { name: "flag2", value: false },
    ]);
  });

  it("uses the initialData passed to the plugin without fetching", async () => {
    const fetchSpy = vi.spyOn(global, "fetch");
    const { AbbyPlugin, useFeatureFlag, getFeatureFlagValue } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const { result } = withSetup(() => useFeatureFlag("flag2"), AbbyPlugin, {
      initialData: {
        tests: [],
        flags: [
          { name: "flag1", value: false },
          { name: "flag2", value: true },
        ],
        remoteConfig: [],
      },
    });

    await flushPromises();
    expect(result.value).toBe(true);
    expect(getFeatureFlagValue("flag2")).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("reacts to local updates of a flag", async () => {
    const { AbbyPlugin, useFeatureFlag, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1"],
    });

    const { result } = withSetup(() => useFeatureFlag("flag1"), AbbyPlugin, {
      initialData: {
        tests: [],
        flags: [{ name: "flag1", value: false }],
        remoteConfig: [],
      },
    });
    expect(result.value).toBe(false);

    __abby__.updateFlag("flag1", true);
    expect(result.value).toBe(true);
  });

  it("can be server-rendered with data from getInitialData()", async () => {
    const { AbbyPlugin, useFeatureFlag, getInitialData } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const initialData = await getInitialData();
    expect(initialData).not.toBeNull();

    const { result } = withSetup(() => useFeatureFlag("flag1"), AbbyPlugin, {
      initialData,
    });
    expect(result.value).toBe(true);
  });
});

  it("uses the configured fallback when a flag is omitted from the snapshot", () => {
    const { AbbyPlugin, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["newFeature"],
      settings: {
        flags: {
          fallbackValues: { newFeature: true },
        },
      },
    });

    const { result } = withSetup(() => useFeatureFlag("newFeature"), AbbyPlugin, {
      initialData: {
        tests: [],
        flags: [],
        remoteConfig: [],
      },
    });
    expect(result.value).toBe(true);
  });

  it("keeps a fetched false rather than falling back", () => {
    const { AbbyPlugin, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["newFeature"],
      settings: {
        flags: {
          fallbackValues: { newFeature: true },
        },
      },
    });

    const { result } = withSetup(() => useFeatureFlag("newFeature"), AbbyPlugin, {
      initialData: {
        tests: [],
        flags: [{ name: "newFeature", value: false }],
        remoteConfig: [],
      },
    });
    expect(result.value).toBe(false);
  });
