import {
  Abby, AbbyEventType, HttpService, getABStorageKey, getFFStorageKey,
  getRCStorageKey, type ABConfig, type AbbyConfig, type AbbyDataResponse,
  type RemoteConfigValueString, type StorageServiceOptions,
} from "@tryabby/core";
import Cookies from "js-cookie";
import {
  computed, inject, onMounted, ref, shallowRef, watch,
  type App, type InjectionKey,
} from "vue";

export { defineConfig, type ABConfig, type AbbyConfig } from "@tryabby/core";

export function createAbby<
  const Flag extends string,
  const Tests extends Record<string, ABConfig>,
  const Remote extends Record<string, RemoteConfigValueString>,
>(config: AbbyConfig<Flag, Tests, string[], Extract<keyof Remote, string>, Remote>) {
  type Test = Extract<keyof Tests, string>;
  type RemoteKey = Extract<keyof Remote, string>;
  type Variant<K extends Test> = Tests[K]["variants"][number];

  function storage(keyFor: (project: string, name: string) => string) {
    return {
      get: (name: string) => Cookies.get(keyFor(config.projectId, name)) ?? null,
      set: (name: string, value: string, options?: StorageServiceOptions) =>
        Cookies.set(keyFor(config.projectId, name), value, { expires: options?.expiresInDays }),
    };
  }

  function state(initialData?: AbbyDataResponse) {
    // Core updates the tests object as it selects variants. Give each app
    // its own copy, including separate SSR requests that reuse this plugin.
    const tests = Object.fromEntries(Object.entries(config.tests ?? {}).map(
      ([name, test]) => [name, { ...test }],
    )) as Tests;
    const client = new Abby<Flag, Test, Tests, Remote, RemoteKey>(
      { ...config, tests }, storage(getABStorageKey), storage(getFFStorageKey), storage(getRCStorageKey),
    );
    if (initialData) client.init(initialData);
    const revision = shallowRef(0);
    const unsubscribe = client.subscribe(() => { revision.value++; });
    return { client, revision, unsubscribe };
  }

  const key: InjectionKey<ReturnType<typeof state>> = Symbol("Abby");
  function useState() {
    const current = inject(key);
    if (!current) throw new Error("Install the Abby plugin with app.use(abby) before using its composables.");
    return current;
  }

  function install(app: App, initialData?: AbbyDataResponse) {
    const current = state(initialData);
    app.provide(key, current);
    app.onUnmount(current.unsubscribe);
    if (!initialData && typeof window !== "undefined") void current.client.loadProjectData();
  }

  function useFeatureFlag(name: Flag) {
    const { client, revision } = useState();
    return computed(() => { void revision.value; return client.getFeatureFlag(name); });
  }

  function useRemoteConfig<K extends RemoteKey>(name: K) {
    const { client, revision } = useState();
    return computed(() => { void revision.value; return client.getRemoteConfig(name); });
  }

  function useAbby<K extends Test, const Lookup extends Record<Variant<K>, unknown> | undefined = undefined>(
    name: K, lookup?: Lookup,
  ) {
    const { client, revision } = useState();
    const mounted = ref(false);
    const selected = computed<Variant<K>>(() => {
      void revision.value;
      // The initial render uses the same fallback on the server and client.
      return mounted.value ? client.getTestVariant(name) : config.tests![name].variants[0];
    });
    function track(type: AbbyEventType) {
      if (mounted.value && selected.value) HttpService.sendData({
        url: config.apiUrl, type,
        data: { projectId: config.projectId, testName: name, selectedVariant: selected.value },
      });
    }
    onMounted(() => {
      mounted.value = true;
      watch(selected, () => track(AbbyEventType.PING), { immediate: true });
    });
    type Value = Lookup extends Record<Variant<K>, unknown> ? Lookup[Variant<K>] : Variant<K>;
    const variant = computed(() => (lookup ? lookup[selected.value] : selected.value) as Value);
    return { variant, onAct: () => track(AbbyEventType.ACT) };
  }

  return { install, useAbby, useFeatureFlag, useRemoteConfig };
}
