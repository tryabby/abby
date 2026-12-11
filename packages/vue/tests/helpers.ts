import { type VueWrapper, mount } from "@vue/test-utils";
import Cookie from "js-cookie";
import { type Component, defineComponent, h } from "vue";

// remove all cookies from the current jsdom document
export function clearCookies() {
  const all = Cookie.get();
  Object.keys(all).forEach((key) => Cookie.remove(key));
}

// A minimal test double for @testing-library/react's renderHook:
// it mounts a child component inside the provider and hands back the
// raw return value of the composable (refs/computeds are NOT unwrapped).
export function mountHook<HookResult>(
  Provider: Component,
  hook: () => HookResult
): { wrapper: VueWrapper; result: { current: HookResult } } {
  const holder: { current: HookResult } = {
    current: undefined as unknown as HookResult,
  };

  const Child = defineComponent({
    setup() {
      holder.current = hook();
      return () => null;
    },
  });

  const App = defineComponent({
    setup() {
      return () => h(Provider, undefined, { default: () => h(Child) });
    },
  });

  return { wrapper: mount(App), result: holder };
}

// Mounts only the provider (used for the non-reactive helper functions,
// which still need the initial data fetch to run)
export function mountProvider(Provider: Component): VueWrapper {
  const App = defineComponent({
    setup() {
      return () => h(Provider);
    },
  });

  return mount(App);
}
