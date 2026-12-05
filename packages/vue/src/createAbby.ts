import {
  type ABConfig,
  Abby,
  type AbbyConfig,
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
  type RemoteConfigValueString,
  type RemoteConfigValueStringToType,
  type StorageServiceOptions,
  type ValidatorType,
  getDefaultRemoteConfigValue,
} from "@tryabby/core";
import type { Infer } from "@tryabby/core/validation";
import type { AbbyDevtoolProps, DevtoolsFactory } from "@tryabby/devtools";
import {
  type App,
  type Component,
  type ComputedRef,
  type InjectionKey,
  type Plugin,
  type ShallowRef,
  computed,
  defineComponent,
  getCurrentInstance,
  hasInjectionContext,
  inject,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  watch,
} from "vue";
import {
  FlagStorageService,
  RemoteConfigStorageService,
  TestStorageService,
} from "./StorageService";

export type ABTestReturnValue<Lookup, TestVariant> = Lookup extends undefined
  ? TestVariant
  : TestVariant extends keyof Lookup
    ? Lookup[TestVariant]
    : never;

export type AbbyPluginOptions = {
  /**
   * Project data that was already fetched (e.g. on the server with Nuxt).
   * If it is passed, the plugin will not fetch the data again on the client.
   */
  initialData?: AbbyDataResponse | null;
};

export type withDevtoolsFunction = (
  factory: DevtoolsFactory,
  props: Omit<AbbyDevtoolProps, "abby"> & {
    dangerouslyForceShow?: boolean;
  }
) => Component;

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
  type AbbyInstance = Abby<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    string[],
    User
  >;

  // we need to return the config as a const so that the types are narrowed
  const config = abbyConfig;

  const testStorage = {
    get: (key: string) => {
      if (typeof window === "undefined") return null;
      return TestStorageService.get(abbyConfig.projectId, key);
    },
    set: (key: string, value: any, options?: StorageServiceOptions) => {
      if (typeof window === "undefined" || config.cookies?.disableByDefault)
        return;
      TestStorageService.set(abbyConfig.projectId, key, value, options);
    },
  };

  const flagStorage = {
    get: (key: string) => {
      if (typeof window === "undefined") return null;
      return FlagStorageService.get(abbyConfig.projectId, key);
    },
    set: (key: string, value: any) => {
      if (typeof window === "undefined") return;
      FlagStorageService.set(abbyConfig.projectId, key, value);
    },
  };

  const remoteConfigStorage = {
    get: (key: string) => {
      if (typeof window === "undefined") return null;
      return RemoteConfigStorageService.get(abbyConfig.projectId, key);
    },
    set: (key: string, value: any) => {
      if (typeof window === "undefined") return;
      RemoteConfigStorageService.set(abbyConfig.projectId, key, value);
    },
  };

  const createAbbyInstance = (): AbbyInstance =>
    new Abby<
      FlagName,
      TestName,
      Tests,
      RemoteConfig,
      RemoteConfigName,
      string[],
      User
    >(abbyConfig, testStorage, flagStorage, remoteConfigStorage);

  const sharedAbby = createAbbyInstance();

  // The instance installed for an app is provided to that app, so every
  // lookup made in its injection context (component setup, render, or
  // `app.runWithContext`) reads the app's own instance. This does not depend
  // on async context propagation, so it also works when the plugin is
  // installed after an `await` (e.g. an async Nuxt plugin) or when several
  // server apps are installed before they render.
  const AbbyInstanceKey: InjectionKey<AbbyInstance> = Symbol("abby-instance");

  const currentAbby = (): AbbyInstance => {
    if (hasInjectionContext()) {
      const injected = inject(AbbyInstanceKey, null);
      if (injected) return injected;
    }
    // On the client the plugin installs `sharedAbby`, so a context-free
    // call (including `updateUserProperties`) reaches the same instance
    // the app reads. On the server each app has its own instance; a
    // context-free call must not silently update only `sharedAbby`.
    if (typeof window === "undefined") {
      throw new Error(
        "Standalone Abby helpers must run in the app that installed the plugin during SSR. Use app.runWithContext(() => ...) (in Nuxt: nuxtApp.vueApp.runWithContext(...))."
      );
    }
    return sharedAbby;
  };

  const getProjectDataRequestOptions = () => ({
    projectId: config.projectId,
    environment: config.currentEnvironment as string,
    url: config.apiUrl,
    fetch: config.fetch,
    __experimentalCdnUrl: config.__experimentalCdnUrl
      ? `${config.__experimentalCdnUrl}/${config.projectId}/${config.currentEnvironment}`
      : undefined,
  });

  type AbbyProjectData = ReturnType<AbbyInstance["getProjectData"]>;

  const AbbyInjectionKey: InjectionKey<ShallowRef<AbbyProjectData>> =
    Symbol("abby");

  const useAbbyData = (): ShallowRef<AbbyProjectData> => {
    const data = hasInjectionContext() ? inject(AbbyInjectionKey, null) : null;

    if (!data) {
      throw new Error(
        "useAbbyData must be used within an app that installed the Abby plugin. Call app.use(AbbyPlugin) to fix this error."
      );
    }

    return data;
  };

  /**
   * Vue plugin that makes the Abby data available to all composables.
   *
   * @example
   * const app = createApp(App);
   * app.use(AbbyPlugin); // or app.use(AbbyPlugin, { initialData })
   */
  const AbbyPlugin: Plugin<[AbbyPluginOptions?]> = {
    install(app: App, options?: AbbyPluginOptions) {
      const isServer = typeof window === "undefined";
      // Each server request gets an isolated instance so overlapping
      // installs cannot leak flags, tests, remote config, user
      // properties, or listeners. The client keeps the shared instance.
      const instance = isServer ? createAbbyInstance() : sharedAbby;

      const data = shallowRef<AbbyProjectData>(
        options?.initialData
          ? instance.init(options.initialData)
          : instance.getProjectData()
      );

      // subscribe to changes in the project data
      const unsubscribe = instance.subscribe(() => {
        data.value = instance.getProjectData();
      });

      // load the project data if it hasn't been passed in
      if (!options?.initialData && typeof window !== "undefined") {
        instance.loadProjectData().then((newData) => {
          if (!newData) return;
          // Read live state so later user-property updates and cookie
          // overrides are not overwritten by the snapshot init built.
          data.value = instance.getProjectData();
        });
      }

      app.provide(AbbyInjectionKey, data);
      app.provide(AbbyInstanceKey, instance);

      const originalUnmount = app.unmount.bind(app);
      app.unmount = () => {
        unsubscribe();
        originalUnmount();
      };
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
    variant: ComputedRef<
      Lookup extends undefined
        ? ABTestReturnValue<Lookup, TestVariant> | ""
        : ABTestReturnValue<Lookup, TestVariant> | undefined
    >;
    onAct: () => void;
  } => {
    const data = useAbbyData();
    const abby = currentAbby();

    // always render an empty string before mount to avoid SSR hydration
    // mismatches because the server doesn't know which variant to render
    const selectedVariant = shallowRef("");

    const readVariant = () =>
      data.value.tests[name as unknown as TestName]?.selectedVariant;

    const syncVariant = () => {
      const newVariant =
        readVariant() ??
        abby.getProjectData().tests[name as unknown as TestName]
          ?.selectedVariant;
      // should never be undefined after mount
      if (newVariant !== undefined) {
        selectedVariant.value = newVariant;
      }
    };

    const sendPing = (variant: string) => {
      if (!name || !variant) return;
      HttpService.sendData({
        url: config.apiUrl,
        type: AbbyEventType.PING,
        data: {
          projectId: config.projectId,
          selectedVariant: variant,
          testName: name as string,
        },
      });
    };

    let hasMounted = false;

    if (getCurrentInstance()) {
      onMounted(() => {
        const previous = selectedVariant.value;
        syncVariant();
        hasMounted = true;
        // If the variant was already chosen before mount, the watcher
        // will not fire, so ping it here. A change from "" is pinged by
        // the watcher after this hook, once hasMounted is true.
        if (selectedVariant.value && selectedVariant.value === previous) {
          sendPing(selectedVariant.value);
        }
      });
    } else {
      syncVariant();
    }

    // listen to changes for the current variant
    watch(readVariant, (newVariant) => {
      if (newVariant !== undefined) {
        selectedVariant.value = newVariant;
      }
    });

    // send a ping whenever a variant is shown after mount
    watch(selectedVariant, (variant, previous) => {
      if (!hasMounted || !variant || variant === previous) return;
      sendPing(variant);
    });

    /**
     * This function can be called to indicate that something that
     * uses the selected variant has been rendered.
     * It will automatically send the selected variant to the server.
     */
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

    const variant = computed(() =>
      lookupObject
        ? lookupObject[selectedVariant.value as TestVariant]
        : // Typescript fails here. If we cast selectedVariant to TestVariant
          // it still assumes that it is a string. So we cast it to any instead
          (selectedVariant.value as any)
    ) as ComputedRef<
      Lookup extends undefined
        ? ABTestReturnValue<Lookup, TestVariant> | ""
        : ABTestReturnValue<Lookup, TestVariant> | undefined
    >;

    return { variant, onAct };
  };

  const useFeatureFlag = (name: FlagName): ComputedRef<boolean> => {
    const data = useAbbyData();
    const abby = currentAbby();
    return computed(() => {
      // Stay reactive to the snapshot, then resolve through core so a
      // missing flag uses the configured fallback and a fetched `false` is kept.
      void data.value.flags[name];
      return abby.getFeatureFlag(name);
    });
  };

  /**
   * Returns an Array of all flags with their name and value
   */
  const useFeatureFlags = () => {
    const data = useAbbyData();
    return computed(() =>
      (Object.keys(data.value.flags) as Array<FlagName>).map((flagName) => ({
        name: flagName,
        value: data.value.flags[flagName].value,
      }))
    );
  };

  const resolveRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T,
    snapshot: AbbyProjectData,
    abby: AbbyInstance
  ): RemoteConfigValueStringToType<Config> => {
    const entry = snapshot.remoteConfig[remoteConfigName];
    if (entry !== undefined) {
      return entry.value as RemoteConfigValueStringToType<Config>;
    }

    // Missing entry: core applies local override, then development
    // `devOverrides`, then `fallbackValues`. An undefined result (core
    // returns a present-but-undefined fallback before the default) is
    // treated as absent so the configured or type default still applies.
    // Defined values, including 0, are preserved.
    const configType = config.remoteConfig?.[remoteConfigName];
    const defaultValue = configType
      ? config.settings?.remoteConfig?.defaultValues?.[configType]
      : undefined;

    let fromCore: RemoteConfigValueStringToType<Config> | undefined;
    try {
      fromCore = abby.getRemoteConfig(
        remoteConfigName
      ) as RemoteConfigValueStringToType<Config>;
    } catch {
      fromCore = undefined;
    }
    if (fromCore !== undefined) {
      return fromCore;
    }
    if (defaultValue != null) {
      return defaultValue as RemoteConfigValueStringToType<Config>;
    }
    return getDefaultRemoteConfigValue(
      configType ?? "String"
    ) as RemoteConfigValueStringToType<Config>;
  };

  const useRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): ComputedRef<RemoteConfigValueStringToType<Config>> => {
    const data = useAbbyData();
    const abby = currentAbby();
    return computed(() =>
      resolveRemoteConfig(remoteConfigName, data.value, abby)
    );
  };

  /**
   * Returns an Array of all remote config variables with their name and value
   */
  const useRemoteConfigVariables = () => {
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

  const getFeatureFlagValue = (name: FlagName) => {
    return currentAbby().getFeatureFlag(name);
  };

  const getRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): RemoteConfigValueStringToType<Config> => {
    const abby = currentAbby();
    return resolveRemoteConfig(remoteConfigName, abby.getProjectData(), abby);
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
    const variant = currentAbby().getTestVariant(testName);
    // Typescript looses its typing here, so we cast as any in favor of having
    // better type inference for the user
    if (lookupObject === undefined) {
      return variant as any;
    }

    return lookupObject[variant as TestVariant] as any;
  };

  /**
   * Returns a renderless component that mounts the Abby devtools
   * (only in development unless `dangerouslyForceShow` is set)
   */
  const withDevtools: withDevtoolsFunction = (factory, props) => {
    return defineComponent({
      name: "AbbyDevtools",
      setup() {
        const abby = currentAbby();
        let destroy: (() => void) | undefined;

        onMounted(() => {
          if (
            !props?.dangerouslyForceShow &&
            process.env.NODE_ENV !== "development"
          ) {
            return;
          }
          destroy = factory.create({ ...props, abby });
        });

        onBeforeUnmount(() => {
          destroy?.();
          destroy = undefined;
        });

        return () => null;
      },
    });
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
    return currentAbby().getVariants(name);
  };

  /**
   * Fetches the project data from the Abby API. Use this on the server
   * (e.g. in a Nuxt plugin) and pass the result to the plugin as `initialData`
   * so the client doesn't need to fetch it again.
   */
  const getInitialData = () => {
    return HttpService.getProjectData(getProjectDataRequestOptions());
  };

  const updateUserProperties = (
    user: Partial<{
      -readonly [K in keyof User]: Infer<User[K]>;
    }>
  ) => {
    currentAbby().updateUserProperties(user);
  };

  return {
    AbbyPlugin,
    useAbby,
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
    getInitialData,
    withDevtools,
    get __abby__() {
      return currentAbby();
    },
  };
}
