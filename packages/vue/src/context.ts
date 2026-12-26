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

export type ABTestReturnValue<Lookup, TestVariant> = Lookup extends undefined
  ? TestVariant
  : TestVariant extends keyof Lookup
    ? Lookup[TestVariant]
    : never;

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

  const ABBY_INJECTION_KEY: InjectionKey<ShallowRef<AbbyProjectData>> = Symbol(
    `abby:${abbyConfig.projectId}`
  );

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
      const initial = props.initialData
        ? abby.init(props.initialData)
        : abby.getProjectData();
      const data = shallowRef<AbbyProjectData>({ ...initial });
      let unsubscribe: (() => void) | null = null;

      onMounted(() => {
        unsubscribe = abby.subscribe((nextData) => {
          data.value = { ...nextData };
        });

        if (!props.initialData) {
          abby.loadProjectData().then((loaded) => {
            if (!loaded) return;
            data.value = { ...loaded };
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
      const initial = options?.initialData
        ? abby.init(options.initialData)
        : abby.getProjectData();
      const data = shallowRef<AbbyProjectData>({ ...initial });

      const unsubscribe = abby.subscribe((nextData) => {
        data.value = { ...nextData };
      });

      if (typeof window !== "undefined" && !options?.initialData) {
        abby.loadProjectData().then((loaded) => {
          if (!loaded) return;
          data.value = { ...loaded };
        });
      }

      app.provide(ABBY_INJECTION_KEY, data);

      const appWithUnmount = app as App & {
        onUnmount?: (cb: () => void) => void;
      };
      if (typeof appWithUnmount.onUnmount === "function") {
        appWithUnmount.onUnmount(unsubscribe);
      }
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
    variant: ComputedRef<ABTestReturnValue<Lookup, TestVariant>>;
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
      { flush: "sync" }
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

    const variant = computed<ABTestReturnValue<Lookup, TestVariant>>(() => {
      const current = selectedVariant.value;
      return (
        lookupObject
          ? lookupObject[current as TestVariant]
          : (current as any)
      ) as ABTestReturnValue<Lookup, TestVariant>;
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
          : abby.getRemoteConfig(remoteConfigName)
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
    return abby.getRemoteConfig(remoteConfigName);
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
