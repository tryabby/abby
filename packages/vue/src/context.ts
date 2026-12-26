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

const NOOP_STORAGE = {
  get: (_key: string): string | null => null,
  set: (_key: string, _value: string, _options?: StorageServiceOptions): void =>
    undefined,
};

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
  type ConfigShape = AbbyConfig<
    FlagName,
    Tests,
    string[],
    RemoteConfigName,
    RemoteConfig,
    User
  >;

  type UserProperties = Partial<{
    -readonly [K in keyof User]: Infer<User[K]>;
  }>;

  const cloneConfigForInstance = (src: ConfigShape): ConfigShape => ({
    ...src,
    environments: [...src.environments],
    flags: src.flags ? [...src.flags] : undefined,
    tests: src.tests
      ? (Object.fromEntries(
          (Object.entries(src.tests) as Array<[string, ABConfig]>).map(
            ([name, testCfg]) => [
              name,
              { ...testCfg, variants: [...testCfg.variants] },
            ]
          )
        ) as unknown as Tests)
      : undefined,
    remoteConfig: src.remoteConfig ? { ...src.remoteConfig } : undefined,
    cookies: src.cookies ? { ...src.cookies } : undefined,
    user: src.user
      ? (Object.fromEntries(
          (Object.entries(src.user) as Array<[string, ValidatorType]>).map(
            ([key, validator]) => [key, { ...validator }]
          )
        ) as unknown as User)
      : undefined,
    settings: src.settings
      ? {
          flags: src.settings.flags
            ? {
                ...src.settings.flags,
                devOverrides: src.settings.flags.devOverrides
                  ? { ...src.settings.flags.devOverrides }
                  : undefined,
                fallbackValues: src.settings.flags.fallbackValues
                  ? (Object.fromEntries(
                      Object.entries(
                        src.settings.flags.fallbackValues as Record<
                          string,
                          boolean | Record<string, boolean> | undefined
                        >
                      ).map(([k, v]) => [
                        k,
                        v && typeof v === "object" ? { ...v } : v,
                      ])
                    ) as typeof src.settings.flags.fallbackValues)
                  : undefined,
              }
            : undefined,
          remoteConfig: src.settings.remoteConfig
            ? {
                ...src.settings.remoteConfig,
                defaultValues: src.settings.remoteConfig.defaultValues
                  ? { ...src.settings.remoteConfig.defaultValues }
                  : undefined,
                devOverrides: src.settings.remoteConfig.devOverrides
                  ? { ...src.settings.remoteConfig.devOverrides }
                  : undefined,
                fallbackValues: src.settings.remoteConfig.fallbackValues
                  ? { ...src.settings.remoteConfig.fallbackValues }
                  : undefined,
              }
            : undefined,
        }
      : undefined,
  });

  // Preserve a clean copy of the caller's config so neither the shared live
  // core nor ephemeral per-request SSR cores can mutate each other's config.
  const config = cloneConfigForInstance(abbyConfig);

  const abby = new Abby<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    string[],
    User
  >(
    cloneConfigForInstance(config),
    {
      get: (key: string) => {
        if (typeof window === "undefined") return null;
        return TestStorageService.get(config.projectId, key);
      },
      set: (key: string, value: any, options?: StorageServiceOptions) => {
        if (typeof window === "undefined" || config.cookies?.disableByDefault)
          return;
        TestStorageService.set(config.projectId, key, value, options);
      },
    },
    {
      get: (key: string) => {
        if (typeof window === "undefined") return null;
        return FlagStorageService.get(config.projectId, key);
      },
      set: (key: string, value: any) => {
        if (typeof window === "undefined") return;
        FlagStorageService.set(config.projectId, key, value);
      },
    },
    {
      get: (key: string) => {
        if (typeof window === "undefined") return null;
        return RemoteConfigStorageService.get(config.projectId, key);
      },
      set: (key: string, value: any) => {
        if (typeof window === "undefined") return;
        RemoteConfigStorageService.set(config.projectId, key, value);
      },
    }
  );

  type AbbyInstance = typeof abby;
  type AbbyProjectData = ReturnType<typeof abby.getProjectData>;

  type AbbySnapshot = {
    projectData: AbbyProjectData;
    suppliedFlags: ReadonlySet<string>;
  };

  const ABBY_INJECTION_KEY: InjectionKey<ShallowRef<AbbySnapshot>> = Symbol(
    `abby:${config.projectId}`
  );

  let clientDataLoaded = false;
  const clientServerFlags = new Set<string>();
  const clientOverriddenFlags = new Set<string>();

  const getClientSuppliedFlags = (): Set<string> => {
    const combined = new Set<string>(clientServerFlags);
    for (const name of clientOverriddenFlags) {
      combined.add(name);
    }
    return combined;
  };

  // Track explicit client overrides (including `false`) so `updateFlag`
  // always takes precedence over `fallbackValues` even before load or when a
  // key is omitted from `initialData`.
  const originalUpdateFlag = abby.updateFlag.bind(abby);
  abby.updateFlag = (name: FlagName, value: boolean) => {
    clientOverriddenFlags.add(name);
    originalUpdateFlag(name, value);
  };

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

  const getConfiguredFlagDefault = (
    key: FlagName,
    explicitDefault?: boolean
  ): boolean => {
    if (process.env.NODE_ENV === "development") {
      const devOverride = config.settings?.flags?.devOverrides?.[key];
      if (devOverride != null) {
        return devOverride;
      }
    }

    const fallbackValues = config.settings?.flags?.fallbackValues as
      | Record<string, boolean | Record<string, boolean> | undefined>
      | undefined;
    if (fallbackValues && key in fallbackValues) {
      const fb = fallbackValues[key];
      if (typeof fb === "boolean") {
        return fb;
      }
      if (fb && typeof fb === "object") {
        const envFb = fb[config.currentEnvironment as string];
        if (typeof envFb === "boolean") {
          return envFb;
        }
      }
    }

    if (config.settings?.flags?.defaultValue !== undefined) {
      return config.settings.flags.defaultValue;
    }

    if (explicitDefault !== undefined) {
      return explicitDefault;
    }

    return DEFAULT_FEATURE_FLAG_VALUE;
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
      const defaultValue =
        config.settings?.remoteConfig?.defaultValues?.[rcType];
      if (defaultValue !== undefined) {
        return defaultValue as RemoteConfigValueStringToType<RemoteConfig[T]>;
      }
      return getDefaultRemoteConfigValue(
        rcType
      ) as RemoteConfigValueStringToType<RemoteConfig[T]>;
    }

    return "" as RemoteConfigValueStringToType<RemoteConfig[T]>;
  };

  const safeGetRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T,
    targetAbby: AbbyInstance = abby,
    hasLoadedData = true
  ): RemoteConfigValueStringToType<Config> => {
    if (!hasLoadedData) {
      return getConfiguredRemoteConfigDefault(
        remoteConfigName
      ) as RemoteConfigValueStringToType<Config>;
    }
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
    targetAbby: AbbyInstance = abby,
    suppliedFlags?: ReadonlySet<string>,
    hasLoadedData = true
  ): AbbySnapshot => {
    const resolvedSupplied = new Set<string>(suppliedFlags ?? []);
    const flags = {} as AbbyProjectData["flags"];

    for (const [name, entry] of Object.entries(raw.flags) as Array<
      [FlagName, AbbyProjectData["flags"][FlagName]]
    >) {
      if (resolvedSupplied.has(name)) {
        flags[name] = entry;
      } else if (hasLoadedData) {
        resolvedSupplied.add(name);
        flags[name] = entry;
      } else {
        flags[name] = { value: getConfiguredFlagDefault(name) };
      }
    }

    for (const flagName of config.flags ?? []) {
      if (!(flagName in flags)) {
        flags[flagName] = {
          value: hasLoadedData
            ? targetAbby.getFeatureFlag(flagName)
            : getConfiguredFlagDefault(flagName),
        };
      }
    }

    const remoteConfig = {} as AbbyProjectData["remoteConfig"];
    if (hasLoadedData) {
      for (const [key, entry] of Object.entries(raw.remoteConfig) as Array<
        [RemoteConfigName, AbbyProjectData["remoteConfig"][RemoteConfigName]]
      >) {
        remoteConfig[key] = entry;
      }
    }
    for (const key of Object.keys(
      config.remoteConfig ?? {}
    ) as Array<RemoteConfigName>) {
      if (!(key in remoteConfig) || remoteConfig[key] === undefined) {
        remoteConfig[key] = {
          value: safeGetRemoteConfig(
            key,
            targetAbby,
            hasLoadedData
          ) as RemoteConfigValue,
        };
      }
    }

    return {
      projectData: {
        tests: { ...raw.tests },
        flags,
        remoteConfig,
      },
      suppliedFlags: resolvedSupplied,
    };
  };

  /**
   * Build a request-isolated snapshot without reading or mutating the shared
   * `abby` instance or caller `abbyConfig`. Uses a deep-cloned config and
   * no-op storage inside an ephemeral per-request `Abby` instance so SSR
   * evaluates `devOverrides`, `fallbackValues`, and `ruleSet` identically to
   * client core while keeping concurrent requests strictly isolated.
   */
  const buildIsolatedProjectData = (
    initialData?: AbbyDataResponse,
    user?: UserProperties
  ): AbbySnapshot => {
    const isolatedAbby = new Abby<
      FlagName,
      TestName,
      Tests,
      RemoteConfig,
      RemoteConfigName,
      string[],
      User
    >(cloneConfigForInstance(config), NOOP_STORAGE, NOOP_STORAGE, NOOP_STORAGE);

    if (user && config.user) {
      isolatedAbby.updateUserProperties(user);
    }

    if (!initialData) {
      const raw = isolatedAbby.getProjectData();
      return normalizeProjectData(raw, isolatedAbby, new Set(), false);
    }

    const supplied = new Set<string>(
      (initialData.flags ?? []).map((item) => item.name)
    );
    const raw = isolatedAbby.init(initialData);
    return normalizeProjectData(raw, isolatedAbby, supplied, true);
  };

  const buildClientSnapshotFromCore = (
    nextData: AbbyProjectData,
    explicitSupplied?: ReadonlySet<string>
  ): AbbySnapshot => {
    if (explicitSupplied) {
      for (const name of explicitSupplied) {
        clientServerFlags.add(name);
      }
    }

    return normalizeProjectData(
      nextData,
      abby,
      getClientSuppliedFlags(),
      clientDataLoaded
    );
  };

  const applyClientInitialData = (
    initialData: AbbyDataResponse
  ): AbbySnapshot => {
    clientDataLoaded = true;
    clientServerFlags.clear();
    for (const item of initialData.flags ?? []) {
      clientServerFlags.add(item.name);
    }
    const raw = abby.init(initialData);
    return normalizeProjectData(raw, abby, getClientSuppliedFlags(), true);
  };

  const applyClientLoadedData = (loaded: AbbyProjectData): AbbySnapshot => {
    clientDataLoaded = true;
    for (const name of Object.keys(loaded.flags)) {
      clientServerFlags.add(name);
    }
    return normalizeProjectData(loaded, abby, getClientSuppliedFlags(), true);
  };

  const useAbbySnapshot = (): ShallowRef<AbbySnapshot> => {
    const snapshot = inject(ABBY_INJECTION_KEY, null);

    if (!snapshot) {
      throw new Error(
        "useAbbyData must be used within an AbbyProvider or an app with AbbyPlugin installed. Wrap a parent component in <AbbyProvider> or call app.use(AbbyPlugin) to fix this error."
      );
    }

    return snapshot;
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
        : props.initialData
          ? applyClientInitialData(props.initialData)
          : buildClientSnapshotFromCore(abby.getProjectData());

      const snapshot = shallowRef<AbbySnapshot>(initial);
      let unsubscribe: (() => void) | null = null;
      let isDisposed = false;

      // Subscribe before synchronous child components mount on the client,
      // and watch reactive `props.user` updates; strictly skipped during SSR.
      if (!isSSR) {
        unsubscribe = abby.subscribe((nextData) => {
          snapshot.value = buildClientSnapshotFromCore(nextData);
        });

        if (config.user) {
          watch(
            () => props.user,
            (nextUser) => {
              if (nextUser && Object.keys(nextUser).length > 0) {
                abby.updateUserProperties(nextUser);
              }
            },
            { deep: true }
          );
        }
      }

      onMounted(() => {
        if (!props.initialData) {
          abby.loadProjectData().then((loaded) => {
            if (isDisposed || !loaded) return;
            snapshot.value = applyClientLoadedData(loaded);
          });
        }
      });

      onUnmounted(() => {
        isDisposed = true;
        unsubscribe?.();
        unsubscribe = null;
      });

      provide(ABBY_INJECTION_KEY, snapshot);

      return () => slots.default?.() ?? null;
    },
  }) as unknown as DefineComponent<AbbyProviderProps<User>>;

  const AbbyPlugin: Plugin<[AbbyPluginOptions<User>?]> = {
    install(app: App, options?: AbbyPluginOptions<User>) {
      // Keep install SSR-safe: provide a request-isolated snapshot without
      // reading, mutating, or subscribing to the shared `abby` instance.
      const snapshot = shallowRef<AbbySnapshot>(
        buildIsolatedProjectData(options?.initialData, options?.user)
      );

      app.provide(ABBY_INJECTION_KEY, snapshot);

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
          let isDisposed = false;

          if (options?.user && config.user) {
            abby.updateUserProperties(options.user);
          }

          if (options?.initialData) {
            snapshot.value = applyClientInitialData(options.initialData);
          } else {
            snapshot.value = buildClientSnapshotFromCore(abby.getProjectData());
          }

          let unsubscribe: (() => void) | null = abby.subscribe((nextData) => {
            snapshot.value = buildClientSnapshotFromCore(nextData);
          });

          const cleanup = () => {
            isDisposed = true;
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
              app.unmount = originalUnmount;
              cleanup();
              return originalUnmount(...unmountArgs);
            }) as App["unmount"];
          }

          if (!options?.initialData) {
            abby.loadProjectData().then((loaded) => {
              if (isDisposed || !loaded) return;
              snapshot.value = applyClientLoadedData(loaded);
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
    const snapshot = useAbbySnapshot();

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
      () =>
        snapshot.value.projectData.tests[name as unknown as TestName]
          ?.selectedVariant,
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
        snapshot.value.projectData.tests[name as unknown as TestName]
          ?.selectedVariant ??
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

  const useFeatureFlag = (
    name: FlagName,
    defaultValue?: boolean
  ): ComputedRef<boolean> => {
    const snapshot = useAbbySnapshot();
    return computed(() => {
      const { projectData, suppliedFlags } = snapshot.value;
      if (suppliedFlags.has(name)) {
        const entry = projectData.flags[name];
        if (entry !== undefined) {
          return entry.value;
        }
      }
      return getConfiguredFlagDefault(name, defaultValue);
    });
  };

  /**
   * Returns a reactive array of all flags with their name and value
   */
  const useFeatureFlags = (): ComputedRef<
    Array<{ name: FlagName; value: boolean }>
  > => {
    const snapshot = useAbbySnapshot();
    return computed(() => {
      const { projectData, suppliedFlags } = snapshot.value;
      return (Object.keys(projectData.flags) as Array<FlagName>).map(
        (flagName) => ({
          name: flagName,
          value: suppliedFlags.has(flagName)
            ? projectData.flags[flagName].value
            : getConfiguredFlagDefault(flagName),
        })
      );
    });
  };

  const useRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): ComputedRef<RemoteConfigValueStringToType<Config>> => {
    const snapshot = useAbbySnapshot();
    return computed(() => {
      const entry = snapshot.value.projectData.remoteConfig[remoteConfigName];
      return (
        entry !== undefined
          ? entry.value
          : safeGetRemoteConfig(remoteConfigName, abby, clientDataLoaded)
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
    const snapshot = useAbbySnapshot();
    return computed(
      () =>
        (
          Object.keys(
            snapshot.value.projectData.remoteConfig
          ) as Array<RemoteConfigName>
        ).map((configName) => ({
          name: configName,
          value: snapshot.value.projectData.remoteConfig[configName].value,
        })) as Array<{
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
    if (
      !clientDataLoaded &&
      !clientServerFlags.has(name) &&
      !clientOverriddenFlags.has(name)
    ) {
      return getConfiguredFlagDefault(name);
    }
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
    return safeGetRemoteConfig(remoteConfigName, abby, clientDataLoaded);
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
