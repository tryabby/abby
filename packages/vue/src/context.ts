import {
  type ABConfig,
  Abby,
  type AbbyConfig,
  type AbbyDataResponse,
  AbbyEventType,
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
  type DefineComponent,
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

export type AbbyPluginOptions<
  User extends Record<string, ValidatorType> = Record<string, ValidatorType>,
> = {
  initialData?: AbbyDataResponse;
  user?: Partial<{
    -readonly [K in keyof User]: Infer<User[K]>;
  }>;
};

export type AbbyProviderProps<
  User extends Record<string, ValidatorType> = Record<string, ValidatorType>,
> = AbbyPluginOptions<User>;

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

  type UserProperties = Partial<{
    -readonly [K in keyof User]: Infer<User[K]>;
  }>;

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

  type AbbyInstance = typeof abby;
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
    if (
      fallbackValues &&
      key in fallbackValues &&
      fallbackValues[key] !== undefined
    ) {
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

  const safeGetRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T,
    targetAbby: AbbyInstance = abby
  ): RemoteConfigValueStringToType<Config> => {
    try {
      return targetAbby.getRemoteConfig(
        remoteConfigName
      ) as RemoteConfigValueStringToType<Config>;
    } catch {
      return getConfiguredRemoteConfigDefault(
        remoteConfigName
      ) as RemoteConfigValueStringToType<Config>;
    }
  };

  const normalizeProjectData = (
    raw: AbbyProjectData,
    targetAbby: AbbyInstance = abby
  ): AbbyProjectData => {
    const flags = { ...raw.flags } as AbbyProjectData["flags"];
    for (const flagName of config.flags ?? []) {
      if (!(flagName in flags)) {
        flags[flagName] = { value: targetAbby.getFeatureFlag(flagName) };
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
          value: safeGetRemoteConfig(key, targetAbby) as RemoteConfigValue,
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
   * Build a request-isolated snapshot without reading or mutating the shared
   * `abby` instance. Uses an ephemeral per-request `Abby` instance so SSR
   * evaluates `devOverrides` and `ruleSet` identically to client core while
   * keeping concurrent requests strictly isolated. When `initialData` is
   * omitted, only configured defaults are rendered.
   */
  const buildIsolatedProjectData = (
    initialData?: AbbyDataResponse,
    user?: UserProperties
  ): AbbyProjectData => {
    const isolatedAbby = new Abby<
      FlagName,
      TestName,
      Tests,
      RemoteConfig,
      RemoteConfigName,
      string[],
      User
    >(abbyConfig);

    if (user && config.user) {
      isolatedAbby.updateUserProperties(user);
    }

    const raw = initialData
      ? isolatedAbby.init(initialData)
      : isolatedAbby.getProjectData();

    return normalizeProjectData(raw, isolatedAbby);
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
      user: {
        type: Object as PropType<UserProperties>,
        required: false,
        default: undefined,
      },
    },
    setup(props, { slots }) {
      const isSSR = isServerComponentContext();
      if (!isSSR && props.user && config.user) {
        abby.updateUserProperties(props.user);
      }
      const initial = isSSR
        ? buildIsolatedProjectData(props.initialData, props.user)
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
  }) as unknown as DefineComponent<AbbyProviderProps<User>>;

  const AbbyPlugin: Plugin<[AbbyPluginOptions<User>?]> = {
    install(app: App, options?: AbbyPluginOptions<User>) {
      // Keep install SSR-safe: provide a request-isolated snapshot without
      // reading, mutating, or subscribing to the shared `abby` instance.
      const data = shallowRef<AbbyProjectData>(
        buildIsolatedProjectData(options?.initialData, options?.user)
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
          if (options?.user && config.user) {
            abby.updateUserProperties(options.user);
          }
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

    // Use `null` as the internal unselected sentinel so an empty string ("")
    // remains distinguishable as a valid configured variant after mount.
    const selectedVariant = ref<string | null>(null);
    let isMounted = false;

    watch(
      selectedVariant,
      (currentVariant) => {
        if (!isMounted || !name || currentVariant === null) return;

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
          ?.selectedVariant;
      if (current !== undefined) {
        selectedVariant.value = current;
      }
    });

    const onAct = () => {
      if (selectedVariant.value === null) return;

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
      if (current === null) {
        return (lookupObject ? undefined : "") as UseAbbyReturnValue<
          Lookup,
          TestVariant
        >;
      }
      if (lookupObject) {
        return lookupObject[current as TestVariant] as UseAbbyReturnValue<
          Lookup,
          TestVariant
        >;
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

  /**
   * Client-only direct helper reading from the shared Abby instance.
   * During SSR, use `useFeatureFlag` inside `AbbyProvider` or `AbbyPlugin`
   * so each request reads its isolated `initialData` snapshot.
   */
  const getFeatureFlagValue = (name: FlagName): boolean => {
    return abby.getFeatureFlag(name);
  };

  /**
   * Client-only direct helper reading from the shared Abby instance.
   * During SSR, use `useRemoteConfig` inside `AbbyProvider` or `AbbyPlugin`
   * so each request reads its isolated `initialData` snapshot.
   */
  const getRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): RemoteConfigValueStringToType<Config> => {
    return safeGetRemoteConfig(remoteConfigName);
  };

  /**
   * Client-only direct helper reading from the shared Abby instance.
   * During SSR, use `useAbby` inside `AbbyProvider` or `AbbyPlugin` to avoid
   * hydration mismatches.
   */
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

  const updateUserProperties = (user: UserProperties) => {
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
