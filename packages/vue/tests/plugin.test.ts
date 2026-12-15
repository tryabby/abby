import { mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { createAbby } from "../src";

describe("AbbyPlugin", () => {
  it("provides the data to all composables", async () => {
    const { AbbyPlugin, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
    });

    const Component = defineComponent({
      setup() {
        const flag1 = useFeatureFlag("flag1");
        return () => h("span", { "data-testid": "flag1" }, String(flag1.value));
      },
    });

    const wrapper = mount(Component, { global: { plugins: [AbbyPlugin] } });
    await vi.waitFor(() => expect(wrapper.text()).toEqual("true"));
    wrapper.unmount();
  });

  it("accepts initial data and doesn't fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { AbbyPlugin, useFeatureFlag } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1"],
    });

    const Component = defineComponent({
      setup() {
        const flag1 = useFeatureFlag("flag1");
        return () => h("span", String(flag1.value));
      },
    });

    const wrapper = mount(Component, {
      global: {
        plugins: [
          [
            AbbyPlugin,
            {
              initialData: {
                flags: [{ name: "flag1", value: true }],
                tests: [],
                remoteConfig: [],
              },
            },
          ],
        ],
      },
    });

    expect(wrapper.text()).toEqual("true");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
