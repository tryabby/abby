import {
  type ABConfig,
  Abby,
  type AbbyConfig,
  type AbbyDataResponse,
  AbbyEventType,
  DEFAULT_FEATURE_FLAG_VALUE,
  HttpService,
  type RemoteConfigValue,
  type RemoteConfigValueString,
  type RemoteConfigValueStringToType,
  type StorageServiceOptions,
  type ValidatorType,
  getDefaultRemoteConfigValue,
} from "@tryabby/core";
import type { Infer } from "@tryabby/core/validation";
import {
  type App,
  type ComputedRef,
  type InjectionKey,
  type Plugin,
  type PropType,
  type ShallowRef,
  computed,
  defineComponent,
  getCurrentInstance,
  inject,
  onMounted,
  onUnmounted,
  provide,
  ref,
  shallowRef,
  watch,
} from "vue";
import {
  FlagStorageService,
  RemoteConfigStorageService,
  TestStorageService,
} from "./StorageService";

const VUE_SSR_CONTEXT_KEY = Symbol.for("v-scx");

export type ABTestReturnValue<Lookup, TestVariant> = Lookup extends undefined
  ? TestVariant
  : TestVariant extends keyof Lookup
    ? Lookup[TestVariant]
    : never;

export type UseAbbyReturnValue<Lookup, TestVariant> = Lookup extends undefined
  ? TestVariant | ""
  : TestVariant extends keyof Lookup
    ? Lookup[TestVariant] | undefined
    : undefined;

export type AbbyPluginOptions = {
  initialData?: AbbyDataResponse;
};

export function createAbby<
  const FlagName extends string,
  const TestName extends string,
  const Tests extends Record<TestName, ABConfig>,
  const RemoteConfig extends Record<RemoteConfigName, RemoteConfigValueString>,
  const RemoteConfigName extends Extract<keyof RemoteConfig, string>,
  const User extends Record<string, ValidatorType> = Record<
    string,
    ValidatorType
  >,
>(
  abbyConfig: AbbyConfig<
    FlagName,
    Tests,
    string[],
    RemoteConfigName,
    RemoteConfig,
    User
  >
) {
  const config = abbyConfig;

  const abby = new Abby<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    string[],
    User
  >(
    abbyConfig,
    {
      get: (key: string) => {
        if (typeof window === "undefined") return null;
        return TestStorageService.get(abbyConfig.projectId, key);
      },
      set: (key: string, value: any, options?: StorageServiceOptions) => {
        if (typeof window === "undefined" || config.cookies?.disableByDefault)
          return;
        TestStorageService.set(abbyConfig.projectId, key, value, options);
      },
    },
    {
      get: (key: string) => {
        if (typeof window === "undefined") return null;
        return FlagStorageService.get(abbyConfig.projectId, key);
      },
      set: (key: string, value: any) => {
        if (typeof window === "undefined") return;
        FlagStorageService.set(abbyConfig.projectId, key, value);
      },
    },
    {
      get: (key: string) => {
        if (typeof window === "undefined") return null;
        return RemoteConfigStorageService.get(abbyConfig.projectId, key);
      },
      set: (key: string, value: any) => {
        if (typeof window === "undefined") return;
        RemoteConfigStorageService.set(abbyConfig.projectId, key, value);
      },
    }
  );

  type AbbyProjectData = ReturnType<typeof abby.getProjectData>;

  const ABBY_INJECTION_KEY: InjectionKey<ShallowRef<AbbyProjectData>> = Symbol(
    `abby:${abbyConfig.projectId}`
  );

  const isServerComponentContext = (): boolean => {
    if (typeof window === "undefined") return true;
    const instance = getCurrentInstance();
    const provides = (
      instance?.appContext as
        | { provides?: Record<PropertyKey, unknown> }
        | undefined
    )?.provides;
    return Boolean(provides && VUE_SSR_CONTEXT_KEY in provides);
  };

  const getConfiguredRemoteConfigDefault = <T extends RemoteConfigName>(
    key: T
  ): RemoteConfigValueStringToType<RemoteConfig[T]> => {
    if (process.env.NODE_ENV === "development") {
      const devOverride = (
        config.settings?.remoteConfig?.devOverrides as
          | Record<string, unknown>
          | undefined
      )?.[key];
      if (devOverride != null) {
        return devOverride as RemoteConfigValueStringToType<RemoteConfig[T]>;
      }
    }

    const fallbackValues = config.settings?.remoteConfig?.fallbackValues as
      | Record<string, unknown>
      | undefined;
    if (fallbackValues && key in fallbackValues && fallbackValues[key] !== undefined) {
      return fallbackValues[key] as RemoteConfigValueStringToType<
        RemoteConfig[T]
      >;
    }

    const rcType = config.remoteConfig?.[key];
    if (rcType) {
      const defaultValue = config.settings?.remoteConfig?.defaultValues?.[rcType];
      if (defaultValue !== undefined) {
        return defaultValue as RemoteConfigValueStringToType<RemoteConfig[T]>;
      }
      return getDefaultRemoteConfigValue(rcType) as RemoteConfigValueStringToType<
        RemoteConfig[T]
      >;
    }

    return "" as RemoteConfigValueStringToType<RemoteConfig[T]>;
  };

  const getConfiguredFlagDefault = (key: FlagName): boolean => {
    if (process.env.NODE_ENV === "development") {
      const devOverride = config.settings?.flags?.devOverrides?.[key];
      if (devOverride != null) {
        return devOverride;
      }
    }

    const fallbackValues = config.settings?.flags?.fallbackValues;
    if (fallbackValues && key in fallbackValues && fallbackValues[key] !== undefined) {
      return fallbackValues[key] as boolean;
    }

    return config.settings?.flags?.defaultValue ?? DEFAULT_FEATURE_FLAG_VALUE;
  };

  const safeGetRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): RemoteConfigValueStringToType<Config> => {
    try {
      return abby.getRemoteConfig(remoteConfigName) as RemoteConfigValueStringToType<Config>;
    } catch {
      return getConfiguredRemoteConfigDefault(
        remoteConfigName
      ) as RemoteConfigValueStringToType<Config>;
    }
  };

  const normalizeProjectData = (raw: AbbyProjectData): AbbyProjectData => {
    const flags = { ...raw.flags } as AbbyProjectData["flags"];
    for (const flagName of config.flags ?? []) {
      if (!(flagName in flags)) {
        flags[flagName] = { value: abby.getFeatureFlag(flagName) };
      }
    }

    const remoteConfig = {
      ...raw.remoteConfig,
    } as AbbyProjectData["remoteConfig"];
    for (const key of Object.keys(
      config.remoteConfig ?? {}
    ) as Array<RemoteConfigName>) {
      if (!(key in remoteConfig) || remoteConfig[key] === undefined) {
        remoteConfig[key] = {
          value: safeGetRemoteConfig(key) as RemoteConfigValue,
        };
      }
    }

    return {
      tests: { ...raw.tests },
      flags,
      remoteConfig,
    };
  };

  /**
   * Build an isolated snapshot from `initialData` without mutating the shared
   * `abby` instance. Used during SSR so concurrent requests never overwrite
   * each other's provided state.
   */
  const buildIsolatedProjectData = (
    initialData?: AbbyDataResponse
  ): AbbyProjectData => {
    if (!initialData) {
      return normalizeProjectData(abby.getProjectData());
    }

    const tests = { ...(config.tests ?? {}) } as AbbyProjectData["tests"];
    for (const item of initialData.tests ?? []) {
      if (item.name in tests) {
        tests[item.name as TestName] = {
          ...tests[item.name as TestName],
          weights: item.weights,
        };
      }
    }

    const flags = {} as AbbyProjectData["flags"];
    for (const flagName of config.flags ?? []) {
      flags[flagName] = { value: getConfiguredFlagDefault(flagName) };
    }
    for (const item of initialData.flags ?? []) {
      flags[item.name as FlagName] = {
        value: item.value,
        ruleSet: item.ruleSet,
      };
    }

    const remoteConfig = {} as AbbyProjectData["remoteConfig"];
    for (const key of Object.keys(
      config.remoteConfig ?? {}
    ) as Array<RemoteConfigName>) {
      remoteConfig[key] = {
        value: getConfiguredRemoteConfigDefault(key) as RemoteConfigValue,
      };
    }
    for (const item of initialData.remoteConfig ?? []) {
      remoteConfig[item.name as RemoteConfigName] = {
        value: item.value,
        ruleSet: item.ruleSet,
      };
    }

    return { tests, flags, remoteConfig };
  };

  const useAbbyData = (): ShallowRef<AbbyProjectData> => {
    const data = inject(ABBY_INJECTION_KEY, null);

    if (!data) {
      throw new Error(
        "useAbbyData must be used within an AbbyProvider or an app with AbbyPlugin installed. Wrap a parent component in <AbbyProvider> or call app.use(AbbyPlugin) to fix this error."
      );
    }

    return data;
  };

  const AbbyProvider = defineComponent({
    name: "AbbyProvider",
    props: {
      initialData: {
        type: Object as PropType<AbbyDataResponse>,
        required: false,
        default: undefined,
      },
    },
    setup(props, { slots }) {
      const isSSR = isServerComponentContext();
      const initial = isSSR
        ? buildIsolatedProjectData(props.initialData)
        : normalizeProjectData(
            props.initialData
              ? abby.init(props.initialData)
              : abby.getProjectData()
          );
      const data = shallowRef<AbbyProjectData>(initial);
      let unsubscribe: (() => void) | null = null;

      // Subscribe before synchronous child components mount on the client,
      // while strictly skipping live subscriptions during SSR.
      if (!isSSR) {
        unsubscribe = abby.subscribe((nextData) => {
          data.value = normalizeProjectData(nextData);
        });
      }

      onMounted(() => {
        if (!props.initialData) {
          abby.loadProjectData().then((loaded) => {
            if (!loaded) return;
            data.value = normalizeProjectData(loaded);
          });
        }
      });

      onUnmounted(() => {
        unsubscribe?.();
        unsubscribe = null;
      });

      provide(ABBY_INJECTION_KEY, data);

      return () => slots.default?.() ?? null;
    },
  });

  const AbbyPlugin: Plugin<[AbbyPluginOptions?]> = {
    install(app: App, options?: AbbyPluginOptions) {
      // Keep install SSR-safe: provide an isolated snapshot without mutating
      // or subscribing to the shared `abby` instance.
      const data = shallowRef<AbbyProjectData>(
        buildIsolatedProjectData(options?.initialData)
      );

      app.provide(ABBY_INJECTION_KEY, data);

      if (typeof window === "undefined") {
        return;
      }

      // Client apps always call `app.mount(...)`, whereas SSR apps pass `app`
      // to `renderToString(app)` and never call `app.mount(...)`. Deferring the
      // live subscription to `mount` keeps concurrent SSR apps isolated (even
      // in jsdom tests) while still subscribing before any child mounts.
      const originalMount = app.mount.bind(app);
      let mounted = false;

      app.mount = ((...mountArgs: Parameters<App["mount"]>) => {
        app.mount = originalMount;

        if (!mounted) {
          mounted = true;
          if (options?.initialData) {
            data.value = normalizeProjectData(abby.init(options.initialData));
          } else {
            data.value = normalizeProjectData(abby.getProjectData());
          }

          let unsubscribe: (() => void) | null = abby.subscribe((nextData) => {
            data.value = normalizeProjectData(nextData);
          });

          const cleanup = () => {
            unsubscribe?.();
            unsubscribe = null;
          };

          const appWithUnmount = app as App & {
            onUnmount?: (cb: () => void) => void;
          };
          if (typeof appWithUnmount.onUnmount === "function") {
            appWithUnmount.onUnmount(cleanup);
          } else {
            const originalUnmount = app.unmount.bind(app);
            app.unmount = ((...unmountArgs: Parameters<App["unmount"]>) => {
              cleanup();
              return originalUnmount(...unmountArgs);
            }) as App["unmount"];
          }

          if (!options?.initialData) {
            abby.loadProjectData().then((loaded) => {
              if (!loaded) return;
              data.value = normalizeProjectData(loaded);
            });
          }
        }

        return originalMount(...mountArgs);
      }) as App["mount"];
    },
  };

  const useAbby = <
    K extends keyof Tests,
    TestVariant extends Tests[K]["variants"][number],
    LookupValue,
    const Lookup extends
      | Record<TestVariant, LookupValue>
      | undefined = undefined,
  >(
    name: K,
    lookupObject?: Lookup
  ): {
    variant: ComputedRef<UseAbbyReturnValue<Lookup, TestVariant>>;
    onAct: () => void;
  } => {
    const data = useAbbyData();

    // Always start with an empty string during SSR to avoid hydration mismatches
    const selectedVariant = ref<string>("");
    let isMounted = false;

    watch(
      selectedVariant,
      (currentVariant) => {
        if (!isMounted || !name || !currentVariant) return;

        HttpService.sendData({
          url: config.apiUrl,
          type: AbbyEventType.PING,
          data: {
            projectId: config.projectId,
            selectedVariant: currentVariant,
            testName: name as string,
          },
        });
      },
      { flush: "post" }
    );

    watch(
      () => data.value.tests[name as unknown as TestName]?.selectedVariant,
      (newVariant) => {
        if (!isMounted) return;
        if (newVariant !== undefined) {
          selectedVariant.value = newVariant;
        }
      },
      { flush: "sync" }
    );

    onMounted(() => {
      isMounted = true;
      const current =
        data.value.tests[name as unknown as TestName]?.selectedVariant ??
        abby.getProjectData().tests[name as unknown as TestName]
          ?.selectedVariant ??
        "";
      selectedVariant.value = current;
    });

    const onAct = () => {
      if (!selectedVariant.value) return;

      HttpService.sendData({
        url: config.apiUrl,
        type: AbbyEventType.ACT,
        data: {
          projectId: config.projectId,
          selectedVariant: selectedVariant.value,
          testName: name as string,
        },
      });
    };

    const variant = computed<UseAbbyReturnValue<Lookup, TestVariant>>(() => {
      const current = selectedVariant.value;
      if (lookupObject) {
        return (
          current ? lookupObject[current as TestVariant] : undefined
        ) as UseAbbyReturnValue<Lookup, TestVariant>;
      }
      return current as UseAbbyReturnValue<Lookup, TestVariant>;
    });

    return {
      variant,
      onAct,
    };
  };

  const useFeatureFlag = (name: FlagName): ComputedRef<boolean> => {
    const data = useAbbyData();
    return computed(() => {
      const entry = data.value.flags[name];
      return entry !== undefined ? entry.value : abby.getFeatureFlag(name);
    });
  };

  /**
   * Returns a reactive array of all flags with their name and value
   */
  const useFeatureFlags = (): ComputedRef<
    Array<{ name: FlagName; value: boolean }>
  > => {
    const data = useAbbyData();
    return computed(() =>
      (Object.keys(data.value.flags) as Array<FlagName>).map((flagName) => ({
        name: flagName,
        value: data.value.flags[flagName].value,
      }))
    );
  };

  const useRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): ComputedRef<RemoteConfigValueStringToType<Config>> => {
    const data = useAbbyData();
    return computed(() => {
      const entry = data.value.remoteConfig[remoteConfigName];
      return (
        entry !== undefined
          ? entry.value
          : safeGetRemoteConfig(remoteConfigName)
      ) as RemoteConfigValueStringToType<Config>;
    });
  };

  /**
   * Returns a reactive array of all remote config variables with their name and value
   */
  const useRemoteConfigVariables = (): ComputedRef<
    Array<{
      name: RemoteConfigName;
      value: RemoteConfigValueStringToType<RemoteConfig[RemoteConfigName]>;
    }>
  > => {
    const data = useAbbyData();
    return computed(
      () =>
        (Object.keys(data.value.remoteConfig) as Array<RemoteConfigName>).map(
          (configName) => ({
            name: configName,
            value: data.value.remoteConfig[configName].value,
          })
        ) as Array<{
          name: RemoteConfigName;
          value: RemoteConfigValueStringToType<RemoteConfig[RemoteConfigName]>;
        }>
    );
  };

  const getFeatureFlagValue = (name: FlagName): boolean => {
    return abby.getFeatureFlag(name);
  };

  const getRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): RemoteConfigValueStringToType<Config> => {
    return safeGetRemoteConfig(remoteConfigName);
  };

  const getABTestValue = <
    K extends keyof Tests,
    TestVariant extends Tests[K]["variants"][number],
    LookupValue,
    const Lookup extends
      | Record<TestVariant, LookupValue>
      | undefined = undefined,
  >(
    testName: K,
    lookupObject?: Lookup
  ): ABTestReturnValue<Lookup, TestVariant> => {
    const variant = abby.getTestVariant(testName);
    if (lookupObject === undefined) {
      return variant as any;
    }

    return lookupObject[variant as TestVariant] as any;
  };

  const getABResetFunction = <T extends keyof Tests>(name: T) => {
    return () => {
      TestStorageService.remove(config.projectId, name as string);
    };
  };

  const getVariants = <T extends keyof Tests>(name: T) => {
    return abby.getVariants(name);
  };

  const updateUserProperties = (
    user: Partial<{
      -readonly [K in keyof User]: Infer<User[K]>;
    }>
  ) => {
    abby.updateUserProperties(user);
  };

  return {
    useAbby,
    AbbyProvider,
    AbbyPlugin,
    useFeatureFlag,
    useFeatureFlags,
    getFeatureFlagValue,
    useRemoteConfig,
    useRemoteConfigVariables,
    getRemoteConfig,
    getABTestValue,
    getABResetFunction,
    getVariants,
    updateUserProperties,
    __abby__: abby,
  };
}
