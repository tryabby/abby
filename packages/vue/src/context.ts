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
} from "@tryabby/core";
import type { Infer } from "@tryabby/core/validation";
import type { AbbyDevtoolProps, DevtoolsFactory } from "@tryabby/devtools";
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

export type withDevtoolsFunction = (
  factory: DevtoolsFactory,
  props: Omit<AbbyDevtoolProps, "abby"> & {
    dangerouslyForceShow?: boolean;
  }
) => DefineComponent;

export type ABTestReturnValue<Lookup, TestVariant> = Lookup extends undefined
  ? TestVariant
  : TestVariant extends keyof Lookup
    ? Lookup[TestVariant]
    : never;

export interface AbbyProviderProps {
  initialData?: AbbyDataResponse;
  cookies?: string;
}

export interface AbbyPluginOptions {
  initialData?: AbbyDataResponse;
  cookies?: string;
  autoLoad?: boolean;
}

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
      set: (key: string, value: any) => {
        if (typeof window === "undefined" || config.cookies?.disableByDefault)
          return;
        TestStorageService.set(abbyConfig.projectId, key, value);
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

  const AbbyContextKey: InjectionKey<ShallowRef<AbbyProjectData>> =
    Symbol("AbbyContext");

  const useAbbyData = (): ShallowRef<AbbyProjectData> => {
    const data = getCurrentInstance() ? inject(AbbyContextKey, null) : null;

    if (!data) {
      throw new Error(
        "useAbbyData must be used within an AbbyProvider. Wrap a parent component in <AbbyProvider> or install abbyPlugin to fix this error."
      );
    }

    return data;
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
    const data = useAbbyData();

    // Render empty string before client mount to avoid SSR hydration mismatches
    const selectedVariant = ref("");

    watch(
      selectedVariant,
      (newVariant, oldVariant) => {
        if (!name || !newVariant || newVariant === oldVariant) return;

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
      { flush: "sync" }
    );

    onMounted(() => {
      const initialVariant =
        data.value.tests[name as unknown as TestName]?.selectedVariant ??
        abby.getProjectData().tests[name as unknown as TestName]
          ?.selectedVariant ??
        "";
      selectedVariant.value = initialVariant;
    });

    watch(
      () => data.value.tests[name as unknown as TestName]?.selectedVariant,
      (newVariant) => {
        if (newVariant !== undefined && selectedVariant.value !== "") {
          selectedVariant.value = newVariant;
        }
      },
      { flush: "sync" }
    );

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

    const variant = computed<ABTestReturnValue<Lookup, TestVariant>>(() => {
      if (lookupObject) {
        return lookupObject[selectedVariant.value as TestVariant] as any;
      }
      return selectedVariant.value as any;
    });

    return {
      onAct,
      variant,
    };
  };

  const useFeatureFlag = (name: FlagName): ComputedRef<boolean> => {
    const data = useAbbyData();
    return computed(() => data.value.flags[name]?.value ?? false);
  };

  /**
   * Returns a reactive ComputedRef array of all flags with their name and value
   */
  const useFeatureFlags = (): ComputedRef<
    Array<{
      name: FlagName;
      value: boolean;
    }>
  > => {
    const data = useAbbyData();
    return computed(() =>
      (Object.keys(data.value.flags) as Array<FlagName>).map((flagName) => ({
        name: flagName,
        value: data.value.flags[flagName].value,
      }))
    );
  };

  /**
   * Returns a reactive ComputedRef array of all remote config variables with their name and value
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

  const createInitialState = (
    initialData?: AbbyDataResponse,
    cookies?: string
  ): AbbyProjectData => {
    const initialized = initialData
      ? abby.init(initialData)
      : abby.getProjectData();
    if (cookies) {
      abby.setLocalOverrides(cookies);
      return abby.getProjectData();
    }
    return initialized;
  };

  const AbbyProvider = defineComponent({
    name: "AbbyProvider",
    props: {
      initialData: {
        type: Object as PropType<AbbyDataResponse>,
        required: false,
        default: undefined,
      },
      cookies: {
        type: String,
        required: false,
        default: undefined,
      },
    },
    setup(props, { slots }) {
      let isMounted = false;
      const data = shallowRef<AbbyProjectData>(
        createInitialState(props.initialData, props.cookies)
      );

      provide(AbbyContextKey, data);

      const unsubscribe = abby.subscribe((newData) => {
        data.value = newData;
      });

      onMounted(() => {
        if (props.initialData || isMounted) return;
        isMounted = true;

        abby.loadProjectData().then((loadedData) => {
          if (!loadedData) return;
          data.value = loadedData;
        });
      });

      onUnmounted(() => {
        unsubscribe();
      });

      return () => slots.default?.() ?? null;
    },
  });

  /**
   * Vue 3 / Nuxt 3 plugin installer (`app.use(abbyPlugin, options)`)
   */
  const abbyPlugin: Plugin<[AbbyPluginOptions?]> = {
    install(app: App, options?: AbbyPluginOptions) {
      const data = shallowRef<AbbyProjectData>(
        createInitialState(options?.initialData, options?.cookies)
      );

      app.provide(AbbyContextKey, data);

      const unsubscribe = abby.subscribe((newData) => {
        data.value = newData;
      });

      if (
        typeof window !== "undefined" &&
        !options?.initialData &&
        options?.autoLoad !== false
      ) {
        abby.loadProjectData().then((loadedData) => {
          if (!loadedData) return;
          data.value = loadedData;
        });
      }

      const originalUnmount = app.unmount;
      app.unmount = function unmountWithAbbyCleanup() {
        unsubscribe();
        return originalUnmount.apply(this);
      };
    },
  };

  /**
   * SSR / Nuxt 3 data loader helper to prefetch Abby project data on the server
   */
  const fetchAbbyData = async (): Promise<AbbyDataResponse | null> => {
    return HttpService.getProjectData({
      url: config.apiUrl,
      projectId: config.projectId,
      environment: config.currentEnvironment,
      fetch: config.fetch,
    });
  };

  const getFeatureFlagValue = (name: FlagName) => {
    return abby.getFeatureFlag(name);
  };

  const useRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): ComputedRef<RemoteConfigValueStringToType<Config>> => {
    const data = useAbbyData();
    return computed(
      () =>
        data.value.remoteConfig[remoteConfigName]
          .value as RemoteConfigValueStringToType<Config>
    );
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
    TName extends keyof Tests,
    TestVariant extends Tests[TName]["variants"][number],
    LookupValue,
    const Lookup extends
      | Record<TestVariant, LookupValue>
      | undefined = undefined,
  >(
    testName: TName,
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
        let destroy: (() => void) | undefined;

        onMounted(() => {
          if (destroy) {
            return;
          }

          if (
            !props?.dangerouslyForceShow &&
            process.env.NODE_ENV !== "development"
          ) {
            return;
          }

          destroy = factory.create({ ...props, abby } as AbbyDevtoolProps);
        });

        onUnmounted(() => {
          destroy?.();
          destroy = undefined;
        });

        return () => null;
      },
    });
  };

  /**
   * Helper function to create a function that resets an A/B test cookie
   */
  const getABResetFunction = <T extends keyof Tests>(name: T) => {
    return () => {
      TestStorageService.remove(config.projectId, name as string);
    };
  };

  /**
   * Helper function to get a list of all variants for a given test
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
    useAbby,
    AbbyProvider,
    abbyPlugin,
    fetchAbbyData,
    useFeatureFlag,
    getFeatureFlagValue,
    useRemoteConfig,
    getRemoteConfig,
    getABTestValue,
    __abby__: abby,
    withDevtools,
    getABResetFunction,
    getVariants,
    useFeatureFlags,
    useRemoteConfigVariables,
    updateUserProperties,
  };
}
