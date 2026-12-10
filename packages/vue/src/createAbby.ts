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
import {
  type App,
  type ComputedRef,
  type InjectionKey,
  type Plugin,
  type PropType,
  type Ref,
  computed,
  defineComponent,
  inject,
  onMounted,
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

export type ABTestReturnValue<Lookup, TestVariant> = Lookup extends undefined
  ? TestVariant
  : TestVariant extends keyof Lookup
    ? Lookup[TestVariant]
    : never;

export type AbbyPluginOptions = {
  /** Data fetched on the server (e.g. in a Nuxt server plugin). When given,
   * no network request is made on the client. */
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
      set: (key: string, value: string) => {
        if (
          typeof window === "undefined" ||
          abbyConfig.cookies?.disableByDefault
        )
          return;
        TestStorageService.set(abbyConfig.projectId, key, value);
      },
    },
    {
      get: (key: string) => {
        if (typeof window === "undefined") return null;
        return FlagStorageService.get(abbyConfig.projectId, key);
      },
      set: (key: string, value: string) => {
        if (typeof window === "undefined") return;
        FlagStorageService.set(abbyConfig.projectId, key, value);
      },
    },
    {
      get: (key: string) => {
        if (typeof window === "undefined") return null;
        return RemoteConfigStorageService.get(abbyConfig.projectId, key);
      },
      set: (key: string, value: string) => {
        if (typeof window === "undefined") return;
        RemoteConfigStorageService.set(abbyConfig.projectId, key, value);
      },
    }
  );

  type AbbyProjectData = ReturnType<typeof abby.getProjectData>;

  type AbbyContext = {
    abby: typeof abby;
    data: Ref<AbbyProjectData>;
    load: () => Promise<AbbyProjectData | undefined>;
  };

  const ABBY_KEY: InjectionKey<AbbyContext> = Symbol("abby");

  const config = abbyConfig;

  // Reactive copy of the project data. It is updated whenever the core
  // instance notifies its listeners (e.g. after loadProjectData resolves).
  // A shallow ref is enough: the data object is always replaced wholesale,
  // never mutated in place.
  const data = shallowRef<AbbyProjectData>(abby.getProjectData());
  abby.subscribe((newData) => {
    data.value = newData as AbbyProjectData;
  });

  let loadPromise: Promise<AbbyProjectData | undefined> | null = null;
  const load = () => {
    if (!loadPromise) {
      loadPromise = abby.loadProjectData().then((loaded) => {
        if (loaded) data.value = loaded as AbbyProjectData;
        return loaded as AbbyProjectData | undefined;
      });
    }
    return loadPromise;
  };

  const context: AbbyContext = { abby, data, load };

  const useAbbyContext = (): AbbyContext => {
    const ctx = inject(ABBY_KEY, null);
    if (!ctx) {
      throw new Error(
        "Abby composables must be used inside <AbbyProvider> or after installing AbbyPlugin. Wrap a parent component in <AbbyProvider> to fix this error."
      );
    }
    return ctx;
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
    const ctx = useAbbyContext();

    // Always render an empty string on the first render to avoid SSR
    // mismatches: the server doesn't know which variant to render.
    // The variant is resolved on the client, after mount.
    const selectedVariant = ref("");

    const resolveVariant = () => {
      const variant =
        ctx.data.value.tests[name as unknown as TestName]?.selectedVariant ??
        abby.getProjectData().tests[name as unknown as TestName]
          ?.selectedVariant ??
        "";
      if (variant) selectedVariant.value = variant;
    };

    onMounted(resolveVariant);

    // The project data may arrive after mount (loadProjectData is async),
    // so resolve again whenever it changes.
    watch(
      () => ctx.data.value.tests[name as unknown as TestName]?.selectedVariant,
      (variant) => {
        if (variant) selectedVariant.value = variant;
      }
    );

    // Notify the server (PING) once a variant has been resolved.
    watch(selectedVariant, (variant) => {
      if (!variant) return;
      HttpService.sendData({
        url: config.apiUrl,
        type: AbbyEventType.PING,
        data: {
          projectId: config.projectId,
          selectedVariant: variant,
          testName: name as string,
        },
      });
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

    const variant = computed(() =>
      lookupObject
        ? lookupObject[selectedVariant.value as TestVariant]
        : // Typescript fails here. If we cast selectedVariant to TestVariant
          // it still assumes that it is a string. So we cast it to any instead
          (selectedVariant.value as any)
    ) as ComputedRef<ABTestReturnValue<Lookup, TestVariant>>;

    return { variant, onAct };
  };

  const useFeatureFlag = (name: FlagName): ComputedRef<boolean> => {
    const ctx = useAbbyContext();
    return computed(() => ctx.data.value.flags[name]?.value ?? false);
  };

  /**
   * Returns an Array of all flags with their name and value
   */
  const useFeatureFlags = (): ComputedRef<
    Array<{ name: FlagName; value: boolean }>
  > => {
    const ctx = useAbbyContext();
    return computed(() =>
      (Object.keys(ctx.data.value.flags) as Array<FlagName>).map(
        (flagName) => ({
          name: flagName,
          value: ctx.data.value.flags[flagName]?.value ?? false,
        })
      )
    );
  };

  /**
   * Returns an Array of all remote config variables with their name and value
   */
  const useRemoteConfigVariables = (): ComputedRef<
    Array<{
      name: RemoteConfigName;
      value: RemoteConfigValueStringToType<RemoteConfig[RemoteConfigName]>;
    }>
  > => {
    const ctx = useAbbyContext();
    return computed(() =>
      (Object.keys(ctx.data.value.remoteConfig) as Array<RemoteConfigName>).map(
        (configName) => ({
          name: configName,
          value: ctx.data.value.remoteConfig[configName]
            .value as RemoteConfigValueStringToType<
            RemoteConfig[RemoteConfigName]
          >,
        })
      )
    );
  };

  const useRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): ComputedRef<RemoteConfigValueStringToType<Config>> => {
    const ctx = useAbbyContext();
    return computed(
      () =>
        ctx.data.value.remoteConfig[remoteConfigName]
          .value as RemoteConfigValueStringToType<Config>
    );
  };

  /**
   * Component to wrap your application. Loads the project data on the
   * client unless `initialData` (fetched on the server) is provided.
   */
  const AbbyProvider = defineComponent({
    name: "AbbyProvider",
    props: {
      initialData: {
        type: Object as PropType<AbbyDataResponse>,
        default: undefined,
      },
    },
    setup(props, { slots }) {
      // Provide the shared context to all descendant composables.
      // We provide the same context object here and in AbbyPlugin so
      // the two can be used together without duplicating state.
      provide(ABBY_KEY, context);

      if (props.initialData) {
        data.value = abby.init(props.initialData) as AbbyProjectData;
      } else {
        onMounted(() => {
          void load();
        });
      }

      return () => (slots.default ? slots.default() : null);
    },
  });

  /**
   * Vue plugin. Install it once in your app entry:
   *
   * ```ts
   * import { createApp } from "vue";
   * import App from "./App.vue";
   * import { createAbby } from "@tryabby/vue";
   *
   * const { AbbyPlugin } = createAbby({ projectId: "123", ... });
   * createApp(App).use(AbbyPlugin).mount("#app");
   * ```
   */
  const AbbyPlugin: Plugin = {
    install(app: App, options?: AbbyPluginOptions) {
      app.provide(ABBY_KEY, context);
      if (options?.initialData) {
        data.value = abby.init(options.initialData) as AbbyProjectData;
      } else if (typeof window !== "undefined") {
        void load();
      }
    },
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
    // Typescript looses its typing here, so we cast as any in favor of having
    // better type inference for the user
    if (lookupObject === undefined) {
      return variant as any;
    }

    return lookupObject[variant as TestVariant] as any;
  };

  /**
   * Simple helper function to create a function that resets an AB test.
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
    useAbby,
    AbbyProvider,
    AbbyPlugin,
    useFeatureFlag,
    getFeatureFlagValue,
    useRemoteConfig,
    getRemoteConfig,
    getABTestValue,
    __abby__: abby,
    getABResetFunction,
    getVariants,
    useFeatureFlags,
    useRemoteConfigVariables,
    updateUserProperties,
  };
}
