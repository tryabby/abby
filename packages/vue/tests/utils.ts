import { mount } from "@vue/test-utils";
import { type Component, defineComponent, h } from "vue";

/**
 * Runs a composable inside a component that is wrapped by the given provider
 * component and returns its result together with the mounted wrapper.
 */
export function mountInProvider<T>(
  AbbyProvider: Component,
  composable: () => T,
  providerProps: Record<string, unknown> = {}
) {
  let result!: T;
  const Child = defineComponent({
    setup() {
      result = composable();
      return () => null;
    },
  });

  const wrapper = mount(AbbyProvider, {
    props: providerProps,
    slots: { default: () => h(Child) },
  });

  return { result, wrapper };
}
