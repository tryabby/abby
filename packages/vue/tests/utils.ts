import { mount } from "@vue/test-utils";
import { type Plugin, defineComponent, h } from "vue";

/**
 * Runs a composable inside the setup function of a mounted component
 * that has the given plugin installed and returns its result.
 */
export function withSetup<T>(
  composable: () => T,
  plugin: Plugin<any>,
  pluginOptions?: unknown
) {
  let result!: T;
  const wrapper = mount(
    defineComponent({
      setup() {
        result = composable();
        return () => h("div");
      },
    }),
    { global: { plugins: [[plugin, pluginOptions]] } }
  );
  return { result, wrapper };
}
