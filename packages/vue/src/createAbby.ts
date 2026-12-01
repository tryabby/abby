import {
  type ABConfig,
  Abby,
  type AbbyConfig,
  type AbbyDataResponse,
  AbbyEventType,
  getDefaultRemoteConfigValue,
  HttpService,
  type RemoteConfigValue,
  type RemoteConfigValueString,
  type RemoteConfigValueStringToType,
  type ValidatorType,
} from "@tryabby/core";
import type { Infer } from "@tryabby/core/validation";
import {
  type App,
  type Component,
  computed,
  type ComputedRef,
  type InjectionKey,
  defineComponent,
  inject,
  onMounted,
  onUnmounted,
  type Plugin,
  provide,
  ref,
  type ShallowRef,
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
  DevtoolsFactory,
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

  const abby = new Abby<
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
      set: (key: string, value: any) => {
        if (typeof window === "undefined" || config.cookies?.disableByDefault)
          return;
        TestStorageService.set(config.projectId, key, value);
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

  type AbbyProjectData = ReturnType<typeof abby.getProjectData>;

  type AbbyContext = {
    abby: typeof abby;
    data: ShallowRef<AbbyProjectData>;
    config: typeof config;
  };

  /**
   * The reactive project data. Every component which injects the Abby context
   * shares this ref, so updates (for example from the devtools) are reflected
   * everywhere.
   */
  const data = shallowRef<AbbyProjectData>(abby.getProjectData());

  abby.subscribe((newData) => {
    data.value = newData as AbbyProjectData;
  });

  let dataRequested = false;

  const ensureData = (initialData?: AbbyDataResponse) => {
    if (initialData) {
      abby.init(initialData);
      dataRequested = true;
      return;
    }
    if (dataRequested) return;
    dataRequested = true;
    void abby.loadProjectData();
  };

  // every createAbby() call gets its own injection key, so multiple Abby
  // instances can live in the same app without clashing
  const ABBY_INJECTION_KEY = Symbol("abby");

  const context: AbbyContext = { abby, data, config };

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
    ensureData(options?.initialData);
    provide(ABBY_INJECTION_KEY as unknown as InjectionKey<AbbyContext>, context);
  };

  /**
   * The Vue plugin. Call `app.use(AbbyPlugin)` to make the composables
   * available in every component.
   */
  const AbbyPlugin: Plugin<[AbbyProviderOptions?]> = {
    install(app: App, options?: AbbyProviderOptions) {
      ensureData(options?.initialData);
      app.provide(ABBY_INJECTION_KEY as unknown as InjectionKey<AbbyContext>, context);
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
    variant: ComputedRef<ABTestReturnValue<Lookup, TestVariant>>;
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

    const variant = computed<ABTestReturnValue<Lookup, TestVariant>>(() => {
      const raw = selectedVariant.value;
      if (!raw) {
        // the empty string is only returned before the component is mounted
        return "" as ABTestReturnValue<Lookup, TestVariant>;
      }
      return (
        lookupObject ? (lookupObject as any)[raw] : raw
      ) as ABTestReturnValue<Lookup, TestVariant>;
    });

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
    const { data } = useAbbyContext();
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
      // because it was added later on), so we use the configured default
      const remoteConfigType = config.remoteConfig?.[remoteConfigName];
      if (!remoteConfigType) {
        return getDefaultRemoteConfigValue("String") as RemoteConfigValueStringToType<Config>;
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
    >(() =>
      (
        Object.keys(data.value.remoteConfig) as Array<RemoteConfigName>
      ).map((configName) => ({
        name: configName,
        value: data.value.remoteConfig[configName].value,
      })) as Array<{
        name: RemoteConfigName;
        value: RemoteConfigValueStringToType<RemoteConfig[RemoteConfigName]>;
      }>
    );
  };

  const getFeatureFlagValue = (name: FlagName) => {
    return abby.getFeatureFlag(name);
  };

  const getRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): RemoteConfigValueStringToType<Config> => {
    return abby.getRemoteConfig(remoteConfigName);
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
    const variant = abby.getTestVariant(testName);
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

        onMounted(() => {
          if (
            !props?.dangerouslyForceShow &&
            process.env.NODE_ENV !== "development"
          ) {
            return;
          }

          destroy = factory.create({
            ...(props as AbbyDevtoolProps),
            abby,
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
    AbbyPlugin,
    AbbyProvider,
    provideAbby,
    useAbby,
    useAbbyData,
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
    __abby__: abby,
  };
}
