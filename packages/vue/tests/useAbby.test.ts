import { AbbyEventType, HttpService } from "@tryabby/core";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";
import { mountInProvider } from "./utils";

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("useAbby", () => {
  it("stores a selected variant and returns one of the variants", async () => {
    const spy = vi.spyOn(TestStorageService, "set");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["OldFooter", "NewFooter"] },
        test2: {
          variants: ["SimonsText", "MatthiasText", "TomsText", "TimsText"],
        },
      },
    });

    const { result } = mountInProvider(AbbyProvider, () => useAbby("test"));
    await nextTick();

    expect(spy).toHaveBeenCalled();
    expect(["OldFooter", "NewFooter"]).toContain(result.variant.value);
  });

  it("uses the persisted value", async () => {
    const persistedValue = "SimonsText";
    const variants = ["SimonsText", "MatthiasText", "TomsText", "TimsText"];

    vi.spyOn(TestStorageService, "get").mockReturnValue(persistedValue);
    const setSpy = vi.spyOn(TestStorageService, "set");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants } },
    });

    const { result } = mountInProvider(AbbyProvider, () => useAbby("test"));
    await nextTick();

    // the stored value should not be overwritten
    expect(setSpy).not.toHaveBeenCalled();
    expect(result.variant.value).toEqual(persistedValue);
  });

  it("looks up the selected variant in the lookup object", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("SimonsText");

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: {
          variants: ["SimonsText", "MatthiasText", "TomsText", "TimsText"],
        },
      },
    });

    const { result } = mountInProvider(AbbyProvider, () =>
      useAbby("test", {
        SimonsText: "a",
        MatthiasText: "b",
        TomsText: "c",
        TimsText: "d",
      })
    );
    await nextTick();

    expect(result.variant.value).toEqual("a");
  });

  it("pings the server once the variant is known", async () => {
    const spy = vi.spyOn(HttpService, "sendData");
    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["A", "B", "C"] } },
    });

    mountInProvider(AbbyProvider, () => useAbby("test"));
    await nextTick();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AbbyEventType.PING,
        data: expect.objectContaining({ projectId: "123", testName: "test" }),
      })
    );
  });

  it("notifies the server with onAct", async () => {
    const spy = vi.spyOn(HttpService, "sendData");
    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["A", "B", "C"] } },
    });

    const { result } = mountInProvider(AbbyProvider, () => useAbby("test"));
    await nextTick();

    result.onAct();

    // first call is the ping
    expect(spy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        type: AbbyEventType.ACT,
        data: expect.objectContaining({
          selectedVariant: result.variant.value,
          testName: "test",
        }),
      })
    );
  });

  it("reacts to a changing test name", async () => {
    vi.spyOn(TestStorageService, "get").mockImplementation(
      (_projectId, testName) => (testName === "first" ? "A" : "Y")
    );

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        first: { variants: ["A", "B"] },
        second: { variants: ["X", "Y"] },
      },
    });

    const name = ref<"first" | "second">("first");
    const { result } = mountInProvider(AbbyProvider, () => useAbby(name));
    await nextTick();
    expect(result.variant.value).toEqual("A");

    name.value = "second";
    await nextTick();
    expect(result.variant.value).toEqual("Y");
  });

  it("updates the variant when the project data is loaded", async () => {
    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["A", "B", "C", "D"] } },
    });

    const { result } = mountInProvider(AbbyProvider, () => useAbby("test"));
    await flushPromises();

    expect(["A", "B", "C", "D"]).toContain(result.variant.value);
  });

  it("throws if it is used outside of a provider", () => {
    const { useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["A", "B"] } },
    });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Component = defineComponent({
      setup() {
        useAbby("test");
        return () => h("div");
      },
    });

    expect(() => mount(Component)).toThrow(/AbbyProvider/);
    warn.mockRestore();
  });
});

describe("helpers", () => {
  it("returns the correct possible variant values", () => {
    const { getVariants } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: { test: { variants: ["A", "B", "C"] } },
    });
    expect(getVariants("test")).toEqual(["A", "B", "C"]);
  });

  it("uses the lookup object when retrieving a variant", () => {
    const { getABTestValue } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: { test: { variants: ["A", "B", "C"] } },
    });

    const activeVariant = getABTestValue("test");
    const lookupObject = { A: 1, B: 2, C: 3 };

    expect(getABTestValue("test", lookupObject)).toEqual(
      lookupObject[activeVariant]
    );
  });

  it("resets a test", () => {
    const removeSpy = vi.spyOn(TestStorageService, "remove");
    const { getABResetFunction } = createAbby({
      environments: [],
      projectId: "123",
      currentEnvironment: "a",
      tests: { test: { variants: ["A", "B"] } },
    });

    getABResetFunction("test")();
    expect(removeSpy).toHaveBeenCalledWith("123", "test");
  });
});
