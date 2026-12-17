import {
  type ABConfig,
  Abby,
  type AbbyConfig,
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
  type RemoteConfigValueString,
  type RemoteConfigValueStringToType,
  type ValidatorType,
  getABStorageKey,
} from "@tryabby/core";
import Cookie from "js-cookie";
import {
  type ComputedRef,
  type InjectionKey,
  type PropType,
  computed,
  defineComponent,
  inject,
  onMounted,
  onScopeDispose,
  provide,
  ref,
  shallowRef,
  watch,
} from "vue";

export { defineConfig, type AbbyConfig, type ABConfig } from "@tryabby/core";

export function createAbby<
  const Flag extends string,
  const Tests extends Record<string, ABConfig>,
  const Remote extends Record<string, RemoteConfigValueString>,
  const User extends Record<string, ValidatorType> = Record<
    string,
    ValidatorType
  >,
>(
  config: AbbyConfig<
    Flag,
    Tests,
    string[],
    Extract<keyof Remote, string>,
    Remote,
    User
  >
) {
  type Test = keyof Tests & string;
  type Variant<K extends Test> = Tests[K]["variants"][number];

  function createContext(initialData?: AbbyDataResponse) {
    // Core fills in weights and selected variants in place. Never share that
    // data between provider instances (including concurrent SSR requests).
    const cookies = { ...config.cookies };
    const client = new Abby<
      Flag,
      Test,
      Tests,
      Remote,
      Extract<keyof Remote, string>,
      string[],
      User
    >(
      { ...config, tests: { ...config.tests } as Tests, cookies },
      {
        get(name) {
          if (typeof document === "undefined" || cookies.disableByDefault)
            return null;
          return Cookie.get(getABStorageKey(config.projectId, name)) ?? null;
        },
        set(name, value, options) {
          if (typeof document !== "undefined") {
            Cookie.set(getABStorageKey(config.projectId, name), value, {
              expires: options?.expiresInDays ?? 365,
            });
          }
        },
      }
    );
    const ready = ref(false);
    const data = shallowRef(initialData ? client.init(initialData) : undefined);
    const unsubscribe = client.subscribe((next) => {
      data.value = next;
    });
    let active = true;
    onScopeDispose(() => {
      active = false;
      unsubscribe();
      ready.value = false;
    });
    onMounted(async () => {
      try {
        if (!initialData) await client.loadProjectData();
      } finally {
        if (active) {
          // If core couldn't fetch the project, use its local defaults.
          data.value ??= client.getProjectData();
          ready.value = true;
        }
      }
    });
    return { client, data, ready };
  }

  const key: InjectionKey<ReturnType<typeof createContext>> = Symbol("Abby");

  const AbbyProvider = defineComponent({
    name: "AbbyProvider",
    props: { initialData: Object as PropType<AbbyDataResponse> },
    setup(props, { slots }) {
      provide(key, createContext(props.initialData));
      return () => slots.default?.();
    },
  });

  function useContext() {
    const context = inject(key, null);
    if (!context) throw new Error("Abby composables require an AbbyProvider");
    return context;
  }

  function useFeatureFlag(name: Flag) {
    const { data, client } = useContext();
    return computed(
      () => data.value?.flags[name]?.value ?? client.getFeatureFlag(name)
    );
  }

  function useRemoteConfig<K extends Extract<keyof Remote, string>>(name: K) {
    const { data, client } = useContext();
    return computed(
      () =>
        (data.value?.remoteConfig[name]?.value ??
          client.getRemoteConfig(name)) as RemoteConfigValueStringToType<
          Remote[K]
        >
    );
  }

  type Experiment<T> = {
    variant: ComputedRef<T | undefined>;
    onAct: () => void;
  };
  function useAbby<K extends Test>(name: K): Experiment<Variant<K>>;
  function useAbby<K extends Test, const M extends Record<Variant<K>, unknown>>(
    name: K,
    lookup: M
  ): Experiment<M[Variant<K>]>;
  function useAbby<K extends Test>(
    name: K,
    lookup?: Record<string, unknown>
  ): Experiment<unknown> {
    const { data, ready } = useContext();
    const selected = computed(() =>
      ready.value ? data.value?.tests[name]?.selectedVariant : undefined
    );
    function track(type: AbbyEventType.PING | AbbyEventType.ACT) {
      const selectedVariant = selected.value;
      if (selectedVariant === undefined) return;
      HttpService.sendData({
        url: config.apiUrl,
        type,
        data: { projectId: config.projectId, testName: name, selectedVariant },
      });
    }
    watch(selected, () => track(AbbyEventType.PING), { immediate: true });
    return {
      variant: computed(() => {
        const raw = selected.value;
        return lookup && raw !== undefined ? lookup[raw] : raw;
      }),
      onAct: () => track(AbbyEventType.ACT),
    };
  }

  return {
    AbbyProvider,
    useAbby,
    useFeatureFlag,
    useRemoteConfig,
    useAbbyClient: () => useContext().client,
  };
}
