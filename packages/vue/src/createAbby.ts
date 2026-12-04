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
  getDefaultRemoteConfigValue,
} from "@tryabby/core";
import type { Infer } from "@tryabby/core/validation";
import {
  type App,
  type Component,
  type ComputedRef,
  type InjectionKey,
  type Plugin,
  type ShallowRef,
  computed,
  defineComponent,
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
import type {
  ABTestReturnValue,
  AbbyDevtoolProps,
  withDevtoolsFunction,
} from "./types";

export type { ABTestReturnValue, withDevtoolsFunction } from "./types";

/**
 * Options which can be passed to the plugin (`app.use(AbbyPlugin, options)`)
 * or to `provideAbby(options)`.
 */
export type AbbyProviderOptions = {
  /**
   * Data (weights, flags, remote config) which was already fetched on the
   * server. When given, no request is made on the client.
   */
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
  // we need to return the config as a const so that the types are narrowed
  const config = abbyConfig;

  const createInstance = () =>
    new Abby<
      FlagName,
      TestName,
      Tests,
      RemoteConfig,
      RemoteConfigName,
      string[],
      User
    >(
      config,
      {
        get: (key: string) => {
          if (typeof window === "undefined") return null;
          return TestStorageService.get(config.projectId, key);
        },
        set: (
          key: string,
          value: any,
          options?: { expiresInDays?: number }
        ) => {
          if (typeof window === "undefined" || config.cookies?.disableByDefault)
            return;
          // forward the configured cookie lifetime, otherwise the storage
          // service falls back to its own default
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

  type AbbyInstance = ReturnType<typeof createInstance>;

  type AbbyProjectData = ReturnType<AbbyInstance["getProjectData"]>;

  type AbbyUserProperties = Partial<{
    -readonly [K in keyof User]: Infer<User[K]>;
  }>;

  type AbbyContext = {
    abby: AbbyInstance;
    data: ShallowRef<AbbyProjectData>;
    config: typeof config;
    updateUserProperties: (user: AbbyUserProperties) => void;
  };

  /**
   * Project data which does not assign an A/B test variant yet.
   *
   * `getProjectData()` picks and persists a variant for every test which has
   * no stored one. Picking it before the weights from the server are known
   * would freeze a variant which was drawn from the local config weights, even
   * when the server weights would have chosen a different one.
   */
  const createUninitializedProjectData = (
    instance: AbbyInstance
  ): AbbyProjectData => ({
    tests: Object.keys(config.tests ?? {}).reduce(
      (acc, testName) => {
        acc[testName as TestName] = {
          ...(config.tests as Tests)[testName as TestName],
          selectedVariant: "",
        };
        return acc;
      },
      {} as AbbyProjectData["tests"]
    ),
    flags: (config.flags ?? []).reduce(
      (acc, flagName) => {
        // reading a flag does not persist anything
        acc[flagName] = { value: instance.getFeatureFlag(flagName) };
        return acc;
      },
      {} as AbbyProjectData["flags"]
    ),
    remoteConfig: (
      Object.keys(config.remoteConfig ?? {}) as Array<RemoteConfigName>
    ).reduce(
      (acc, remoteConfigName) => {
        acc[remoteConfigName] = {
          value: instance.getRemoteConfig(remoteConfigName),
        };
        return acc;
      },
      {} as AbbyProjectData["remoteConfig"]
    ),
  });

  type AbbyScope = {
    abby: AbbyInstance;
    data: ShallowRef<AbbyProjectData>;
    ensureData: (initialData?: AbbyDataResponse) => void;
  };

  // user properties are global to the factory: they are handed to every scope,
  // including the ones which are created later on (for example a second app
  // which installs the plugin afterwards)
  const userProperties: AbbyUserProperties = {};

  // every scope which is currently alive, so a user property update reaches the
  // apps and providers and not only the default instance. Weak refs, because a
  // scope must be collectable — on the server a new one is created per request.
  const liveInstances: Array<WeakRef<AbbyInstance>> = [];

  const trackInstance = (instance: AbbyInstance) => {
    for (let index = liveInstances.length - 1; index >= 0; index--) {
      if (!liveInstances[index].deref()) liveInstances.splice(index, 1);
    }
    liveInstances.push(new WeakRef(instance));
  };

  /**
   * Creates an isolated scope: own core instance, own reactive data and own
   * request state. Two applications (or two providers) which reuse the same
   * `createAbby()` result therefore never see each other's data.
   */
  const createScope = (): AbbyScope => {
    const abby = createInstance();
    const data = shallowRef<AbbyProjectData>(
      createUninitializedProjectData(abby)
    );

    if (Object.keys(userProperties).length > 0) {
      abby.updateUserProperties(userProperties);
    }

    trackInstance(abby);

    // until the server data is in, the reactive state must not be read from
    // `getProjectData()`: that call assigns and persists a variant, and it runs
    // on every notification — for example when user properties change while the
    // request is still in flight.
    let initialized = false;

    // the reactive project data. Every component which injects this scope
    // shares the ref, so updates (for example from the devtools) are reflected
    // everywhere inside of it
    abby.subscribe((newData) => {
      data.value = initialized
        ? (newData as AbbyProjectData)
        : createUninitializedProjectData(abby);
    });

    let dataRequested = false;

    // switches to the instance data, which is the only path that assigns a
    // variant. Called once the server data is in, or after a request failed.
    const markInitialized = () => {
      initialized = true;
      data.value = abby.getProjectData() as AbbyProjectData;
    };

    const ensureData = (initialData?: AbbyDataResponse) => {
      if (initialData) {
        abby.init(initialData);
        dataRequested = true;
        markInitialized();
        return;
      }
      if (dataRequested) return;
      dataRequested = true;
      void abby
        .loadProjectData()
        .then(() => {
          // also runs for an empty response: then the collection is empty and
          // the variants come from the local weights instead of staying empty
          // until the next reload. A returning visitor keeps the stored one.
          markInitialized();
        })
        .catch(() => {
          markInitialized();
        });
    };

    return { abby, data, ensureData };
  };

  // instance for the synchronous helpers and `__abby__`, which work without a
  // component context
  const defaultScope = createScope();

  // every createAbby() call gets its own injection key, so multiple Abby
  // instances can live in the same app without clashing
  const ABBY_INJECTION_KEY = Symbol("abby");

  const createContext = (options?: AbbyProviderOptions): AbbyContext => {
    const scope = createScope();
    scope.ensureData(options?.initialData);

    return {
      abby: scope.abby,
      data: scope.data,
      config,
      // this updater targets the instance of this scope, so a component can
      // update the properties its own flags are evaluated against
      updateUserProperties: (user: AbbyUserProperties) => {
        scope.abby.updateUserProperties(user);
      },
    };
  };

  const useAbbyContext = (): AbbyContext => {
    const injected = inject<AbbyContext | null>(
      ABBY_INJECTION_KEY as unknown as InjectionKey<AbbyContext>,
      null
    );

    if (!injected) {
      throw new Error(
        "Abby is not installed. Call app.use(AbbyPlugin) or call provideAbby() in a parent component before using the Abby composables."
      );
    }

    return injected;
  };

  /**
   * Provides the Abby context for the current component tree. Must be called
   * inside of a setup function.
   */
  const provideAbby = (options?: AbbyProviderOptions) => {
    provide(
      ABBY_INJECTION_KEY as unknown as InjectionKey<AbbyContext>,
      createContext(options)
    );
  };

  /**
   * The Vue plugin. Call `app.use(AbbyPlugin)` to make the composables
   * available in every component.
   */
  const AbbyPlugin: Plugin<[AbbyProviderOptions?]> = {
    install(app: App, options?: AbbyProviderOptions) {
      app.provide(
        ABBY_INJECTION_KEY as unknown as InjectionKey<AbbyContext>,
        createContext(options)
      );
    },
  };

  /**
   * Component which provides the Abby context to its subtree.
   * Handy when you want the context to be scoped instead of app wide or when
   * you want to pass data which was fetched on the server.
   */
  const AbbyProvider = defineComponent({
    name: "AbbyProvider",
    props: {
      initialData: {
        type: Object as () => AbbyDataResponse | undefined,
        required: false,
        default: undefined,
      },
    },
    setup(props, { slots }) {
      provideAbby({ initialData: props.initialData });
      return () => slots.default?.() ?? null;
    },
  });

  /**
   * Returns the raw (reactive) Abby project data.
   */
  const useAbbyData = () => useAbbyContext().data;

  /**
   * Returns the user-property updater of the scope the calling component is
   * rendered in. Use this instead of the helper of the same name when the app
   * or provider is not the default scope: a rule-based flag reads the
   * properties of its own instance, so only this updater reaches it.
   */
  const useUpdateUserProperties = () => useAbbyContext().updateUserProperties;

  const useMounted = () => {
    const isMounted = ref(false);
    onMounted(() => {
      isMounted.value = true;
    });
    return isMounted;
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
    variant: ComputedRef<ABTestReturnValue<Lookup, TestVariant> | "">;
    onAct: () => void;
  } => {
    const { data } = useAbbyContext();
    const isMounted = useMounted();

    // always return an empty string on the server (and on the first render of
    // the client) to avoid hydration mismatches, because the server does not
    // know which variant the current user has
    const selectedVariant = computed<string>(() => {
      if (typeof window === "undefined" || !isMounted.value) return "";
      return (
        data.value.tests[name as unknown as TestName]?.selectedVariant ?? ""
      );
    });

    const variant = computed<ABTestReturnValue<Lookup, TestVariant> | "">(
      () => {
        const raw = selectedVariant.value;
        if (!raw) {
          // the empty string is only returned before the component is mounted
          return "";
        }
        return lookupObject
          ? ((lookupObject as any)[raw] as ABTestReturnValue<
              Lookup,
              TestVariant
            >)
          : (raw as ABTestReturnValue<Lookup, TestVariant>);
      }
    );

    // ping the server as soon as we know which variant is rendered
    watch(
      selectedVariant,
      (newVariant) => {
        if (!newVariant) return;

        HttpService.sendData({
          url: config.apiUrl,
          type: AbbyEventType.PING,
          data: {
            projectId: config.projectId,
            selectedVariant: newVariant,
            testName: name as string,
          },
        });
      },
      { immediate: true }
    );

    const onAct = () => {
      const currentVariant = selectedVariant.value;
      if (!currentVariant) return;

      HttpService.sendData({
        url: config.apiUrl,
        type: AbbyEventType.ACT,
        data: {
          projectId: config.projectId,
          selectedVariant: currentVariant,
          testName: name as string,
        },
      });
    };

    return {
      /**
       * The currently selected variant of the test (or the value of the
       * lookup object for the selected variant). Empty until the component
       * is mounted.
       */
      variant,
      /**
       * Call this function to indicate that the user performed an action
       * which belongs to the test.
       */
      onAct,
    };
  };

  const useFeatureFlag = (name: FlagName) => {
    const { abby, data } = useAbbyContext();
    return computed<boolean>(() => {
      // fall back to the core implementation when the server did not send
      // a value for this flag (for example when it was added later on)
      const entry = data.value.flags[name];
      return entry ? entry.value : abby.getFeatureFlag(name);
    });
  };

  /**
   * Returns an Array of all flags with their name and value
   */
  const useFeatureFlags = () => {
    const { data } = useAbbyContext();
    return computed<Array<{ name: FlagName; value: boolean }>>(() =>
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
  ) => {
    const { data } = useAbbyContext();
    return computed<RemoteConfigValueStringToType<Config>>(() => {
      const entry = data.value.remoteConfig[remoteConfigName];
      if (entry) return entry.value as RemoteConfigValueStringToType<Config>;

      // the server did not send a value for this variable (for example
      // because it was added later on), so we use the configured fallback
      // first and the configured default for the type second — the same order
      // as the core implementation
      const perVariableFallback =
        config.settings?.remoteConfig?.fallbackValues?.[remoteConfigName];

      if (perVariableFallback !== undefined) {
        return perVariableFallback as RemoteConfigValueStringToType<Config>;
      }

      const remoteConfigType = config.remoteConfig?.[remoteConfigName];
      if (!remoteConfigType) {
        return getDefaultRemoteConfigValue(
          "String"
        ) as RemoteConfigValueStringToType<Config>;
      }

      const configuredDefault =
        config.settings?.remoteConfig?.defaultValues?.[remoteConfigType];

      return (configuredDefault ??
        getDefaultRemoteConfigValue(
          remoteConfigType
        )) as RemoteConfigValueStringToType<Config>;
    });
  };

  /**
   * Returns an Array of all remote config variables with their name and value
   */
  const useRemoteConfigVariables = () => {
    const { data } = useAbbyContext();
    return computed<
      Array<{
        name: RemoteConfigName;
        value: RemoteConfigValueStringToType<RemoteConfig[RemoteConfigName]>;
      }>
    >(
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

  const getFeatureFlagValue = (name: FlagName) => {
    return defaultScope.abby.getFeatureFlag(name);
  };

  const getRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): RemoteConfigValueStringToType<Config> => {
    return defaultScope.abby.getRemoteConfig(remoteConfigName);
  };

  const getABTestValue = <
    TestName extends keyof Tests,
    TestVariant extends Tests[TestName]["variants"][number],
    LookupValue,
    const Lookup extends
      | Record<TestVariant, LookupValue>
      | undefined = undefined,
  >(
    testName: TestName,
    lookupObject?: Lookup
  ): ABTestReturnValue<Lookup, TestVariant> => {
    const variant = defaultScope.abby.getTestVariant(testName);
    if (lookupObject === undefined) {
      return variant as any;
    }
    return lookupObject[variant as TestVariant] as any;
  };

  const withDevtools: withDevtoolsFunction = (factory, props) => {
    return defineComponent({
      name: "AbbyDevtools",
      setup() {
        let destroy: (() => void) | null = null;

        // the devtools belong to the scope they are rendered in. The helper
        // works outside of an Abby provider as well, so we fall back to the
        // default instance then.
        const injected = inject<AbbyContext | null>(
          ABBY_INJECTION_KEY as unknown as InjectionKey<AbbyContext>,
          null
        );
        const instance = injected?.abby ?? defaultScope.abby;

        onMounted(() => {
          if (
            !props?.dangerouslyForceShow &&
            process.env.NODE_ENV !== "development"
          ) {
            return;
          }

          destroy = factory.create({
            ...(props as AbbyDevtoolProps),
            abby: instance,
          });
        });

        onUnmounted(() => {
          destroy?.();
          destroy = null;
        });

        return () => null;
      },
    }) as Component;
  };

  /**
   * Simple helper function create a function that resets an AB test
   * @param name the name of the test
   * @returns A function that can be called to reset the test
   */
  const getABResetFunction = <T extends keyof Tests>(name: T) => {
    return () => {
      TestStorageService.remove(config.projectId, name as string);
    };
  };

  /**
   * Simple helper function to get a list of all variants for a given test
   * @param name the name of the test
   * @returns an array of all variants
   */
  const getVariants = <T extends keyof Tests>(name: T) => {
    return defaultScope.abby.getVariants(name);
  };

  /**
   * Updates the user properties on every live scope (and remembers them for
   * scopes created later on).
   *
   * Prefer `useUpdateUserProperties()` inside of a component when scopes are
   * isolated: that updater targets the instance the component actually reads.
   * This helper exists for the non-component case and for apps which use a
   * single scope.
   */
  const updateUserProperties = (user: AbbyUserProperties) => {
    // validate through the default instance first, so a bad property throws
    // before anything is applied (and before a scope has been touched)
    defaultScope.abby.updateUserProperties(user);

    Object.assign(userProperties, user);

    // the props are global, so every scope has to know about them — not just
    // the default instance
    for (const reference of liveInstances) {
      const instance = reference.deref();
      if (!instance || instance === defaultScope.abby) continue;
      instance.updateUserProperties(user);
    }
  };

  return {
    AbbyPlugin,
    AbbyProvider,
    provideAbby,
    useAbby,
    useAbbyData,
    useUpdateUserProperties,
    useFeatureFlag,
    useFeatureFlags,
    useRemoteConfig,
    useRemoteConfigVariables,
    getFeatureFlagValue,
    getRemoteConfig,
    getABTestValue,
    getABResetFunction,
    getVariants,
    updateUserProperties,
    withDevtools,
    __abby__: defaultScope.abby,
  };
}
