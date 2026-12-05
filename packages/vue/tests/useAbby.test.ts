import { mount } from "@vue/test-utils";
import { AbbyEventType, HttpService } from "@tryabby/core";
import { defineComponent, h, nextTick } from "vue";
import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";
import { withSetup } from "./utils";

function clearCookies() {
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0].trim();
    if (name)
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
}

beforeEach(() => {
  clearCookies();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useAbby", () => {
  it("returns a variant of the test", () => {
    const variants = ["OldFooter", "NewFooter"] as const;
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants } },
    });

    const { result } = withSetup(() => useAbby("test"), AbbyPlugin);
    expect(variants).toContain(result.variant.value);
  });

  it("persists a newly selected variant", () => {
    const spy = vi.spyOn(TestStorageService, "set");
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    withSetup(() => useAbby("test"), AbbyPlugin);
    expect(spy).toHaveBeenCalled();
  });

  it("uses the persisted value", () => {
    const persistedValue = "SimonsText";
    const getSpy = vi
      .spyOn(TestStorageService, "get")
      .mockReturnValue(persistedValue);
    const setSpy = vi.spyOn(TestStorageService, "set");

    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: {
          variants: ["SimonsText", "MatthiasText", "TomsText", "TimsText"],
        },
      },
    });

    const { result } = withSetup(() => useAbby("test"), AbbyPlugin);

    expect(getSpy).toHaveBeenCalled();
    // the stored value should not be overwritten
    expect(setSpy).not.toHaveBeenCalled();
    expect(result.variant.value).toEqual(persistedValue);
  });

  it("returns the value of the lookup object", () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("OldFooter");
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const { result } = withSetup(
      () => useAbby("test", { OldFooter: "old", NewFooter: "new" }),
      AbbyPlugin
    );
    expect(result.variant.value).toBe("old");
  });

  it("sends a ping when a variant is shown and an act on onAct()", () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("NewFooter");
    const sendSpy = vi
      .spyOn(HttpService, "sendData")
      .mockImplementation(() => undefined as any);

    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const { result } = withSetup(() => useAbby("test"), AbbyPlugin);
    return nextTick().then(() => {
      expect(sendSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: AbbyEventType.PING,
          data: {
            projectId: "123",
            selectedVariant: "NewFooter",
            testName: "test",
          },
        })
      );

      result.onAct();
      expect(sendSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: AbbyEventType.ACT,
          data: {
            projectId: "123",
            selectedVariant: "NewFooter",
            testName: "test",
          },
        })
      );
    });
  });

  it("renders the variant inside a template after mount", async () => {
    vi.spyOn(TestStorageService, "get").mockReturnValue("NewFooter");
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["OldFooter", "NewFooter"] } },
    });

    const wrapper = mount(
      defineComponent({
        setup() {
          const { variant } = useAbby("test", {
            OldFooter: "Old footer",
            NewFooter: "New footer",
          });
          return () => h("footer", variant.value);
        },
      }),
      { global: { plugins: [AbbyPlugin] } }
    );

    // nothing is rendered before mount to avoid SSR hydration mismatches
    await nextTick();
    expect(wrapper.text()).toBe("New footer");
  });

  it("throws a helpful error without the plugin", () => {
    const { useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["A", "B"] } },
    });
    expect(() => useAbby("test")).toThrowError(/Abby plugin/);
  });
});
