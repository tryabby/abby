import {
  type ABConfig,
  Abby,
  type AbbyConfig,
  AbbyEventType,
  HttpService,
  type RemoteConfigValueString,
  type RemoteConfigValueStringToType,
  type ValidatorType,
} from "@tryabby/core";
import {
  type ComputedRef,
  computed,
  getCurrentScope,
  onScopeDispose,
  shallowRef,
  watch,
} from "vue";

export { defineConfig, type ABConfig, type AbbyConfig } from "@tryabby/core";

export function createAbby<
  const Flag extends string,
  const Tests extends Record<string, ABConfig>,
  const Remote extends Record<string, RemoteConfigValueString>,
  const Env extends string[],
  const User extends Record<string, ValidatorType> = Record<
    string,
    ValidatorType
  >,
>(
  config: AbbyConfig<
    Flag,
    Tests,
    Env,
    Extract<keyof Remote, string>,
    Remote,
    User
  >
) {
  type Name = Extract<keyof Tests, string>;
  type Key = Extract<keyof Remote, string>;
  type Choice<T extends Name> = Tests[T]["variants"][number];

  // Core reads the assignment again when unrelated flags change. Keep it
  // stable for this app without writing cookies or sharing state across SSR requests.
  const assignments = new Map<string, string>();
  const abby = new Abby<Flag, Name, Tests, Remote, Key, Env, User>(
    {
      ...config,
      tests: config.tests && { ...config.tests },
      // A refresh replaces the initial data. Keep type defaults available
      // even when a key disappears, after overrides and per-key fallbacks.
      settings: {
        ...config.settings,
        remoteConfig: {
          ...config.settings?.remoteConfig,
          defaultValues: {
            String: "",
            Number: 0,
            JSON: {},
            ...config.settings?.remoteConfig?.defaultValues,
          },
        },
      },
    },
    {
      get: (key) => assignments.get(key) ?? null,
      set: (key, value) => assignments.set(key, value),
    }
  );

  function observe<T>(read: () => T): ComputedRef<T> {
    if (!getCurrentScope()) {
      throw new Error(
        "Call Abby composables inside setup() or an active effect scope"
      );
    }
    const value = shallowRef(read());
    const unsubscribe = abby.subscribe(() => {
      value.value = read();
    });
    onScopeDispose(unsubscribe);
    return computed(() => value.value);
  }

  function useFeatureFlag(name: Flag) {
    return observe(() => abby.getFeatureFlag(name));
  }

  function useRemoteConfig<K extends Key>(key: K) {
    return observe<RemoteConfigValueStringToType<Remote[K]>>(() =>
      abby.getRemoteConfig<K, Remote[K]>(key)
    );
  }

  function useAbby<
    T extends Name,
    const Values extends Record<Choice<T>, unknown> | undefined = undefined,
  >(name: T, values?: Values) {
    const selected = observe(() => abby.getTestVariant(name));
    function report(type: AbbyEventType) {
      return HttpService.sendData({
        type,
        url: config.apiUrl,
        data: {
          projectId: config.projectId,
          testName: name,
          selectedVariant: selected.value,
        },
      });
    }
    watch(selected, () => report(AbbyEventType.PING), {
      immediate: true,
      flush: "post",
    });
    type Result = Values extends Record<Choice<T>, unknown>
      ? Values[Choice<T>]
      : Choice<T>;
    const variant = computed(
      () => (values ? values[selected.value] : selected.value) as Result
    );
    return { variant, onAct: () => report(AbbyEventType.ACT) };
  }

  return { abby, useAbby, useFeatureFlag, useRemoteConfig };
}
