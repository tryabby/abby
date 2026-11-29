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

export type withDevtoolsFunction = (
  factory: DevtoolsFactory,
  props: Omit<AbbyDevtoolProps, "abby"> & {
    dangerouslyForceShow?: boolean;
  }
) => DefineComponent;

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

  const abbyInjectionKey: InjectionKey<ShallowRef<AbbyProjectData>> = Symbol(
    `abby:${abbyConfig.projectId}`
  );

  const useAbbyData = (): ShallowRef<AbbyProjectData> => {
    const data = inject(abbyInjectionKey, null);

    if (!data) {
      throw new Error(
        "useAbbyData must be used within an AbbyProvider or an app with AbbyPlugin installed."
      );
    }

    return data;
  };

  const createReactiveState = (initialData?: AbbyDataResponse) => {
    const initial = initialData
      ? abby.init(initialData)
      : abby.getProjectData();
    const dataRef = shallowRef<AbbyProjectData>(initial);

    const unsubscribe = abby.subscribe((nextData) => {
      dataRef.value = nextData;
    });

    const loadIfNeeded = () => {
      if (initialData || typeof window === "undefined") return;
      abby
        .loadProjectData()
        .then((loaded) => {
          if (!loaded) return;
          dataRef.value = loaded;
        })
        .catch(() => {
          // Keep existing defaults/cached project data when network fetch fails.
        });
    };

    return { dataRef, unsubscribe, loadIfNeeded };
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
      const { dataRef, unsubscribe, loadIfNeeded } = createReactiveState(
        props.initialData
      );

      provide(abbyInjectionKey, dataRef);

      onMounted(() => {
        loadIfNeeded();
      });

      onUnmounted(() => {
        unsubscribe();
      });

      return () => (slots.default ? slots.default() : null);
    },
  });

  const AbbyPlugin: Plugin<[AbbyPluginOptions?]> = {
    install(app: App, options?: AbbyPluginOptions) {
      const { dataRef, unsubscribe, loadIfNeeded } = createReactiveState(
        options?.initialData
      );

      app.provide(abbyInjectionKey, dataRef);
      loadIfNeeded();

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
    LookupValue = undefined,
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
    const dataRef = useAbbyData();

    // Render an empty string during SSR/first paint to avoid hydration mismatches.
    const selectedVariant = ref<string>("");
    let lastPingedVariant = "";

    const sendPing = (variantValue: string) => {
      if (!name || !variantValue || variantValue === lastPingedVariant) return;
      lastPingedVariant = variantValue;

      HttpService.sendData({
        url: config.apiUrl,
        type: AbbyEventType.PING,
        data: {
          projectId: config.projectId,
          selectedVariant: variantValue,
          testName: name as string,
        },
      });
    };

    const syncVariant = () => {
      const nextVariant =
        dataRef.value.tests[name as unknown as TestName]?.selectedVariant ??
        abby.getProjectData().tests[name as unknown as TestName]
          ?.selectedVariant ??
        "";
      selectedVariant.value = nextVariant;
      if (typeof window !== "undefined") {
        sendPing(nextVariant);
      }
    };

    onMounted(() => {
      syncVariant();
    });

    watch(
      () => dataRef.value.tests[name as unknown as TestName]?.selectedVariant,
      (nextVariant) => {
        if (nextVariant === undefined || typeof window === "undefined") return;
        selectedVariant.value = nextVariant;
        sendPing(nextVariant);
      }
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

    const variant = computed<ABTestReturnValue<Lookup, TestVariant>>(() => {
      const current = selectedVariant.value;
      if (lookupObject) {
        return lookupObject[current as TestVariant] as ABTestReturnValue<
          Lookup,
          TestVariant
        >;
      }
      return current as any;
    });

    return {
      variant,
      onAct,
    };
  };

  const useFeatureFlag = (name: FlagName): ComputedRef<boolean> => {
    const dataRef = useAbbyData();
    return computed(() => Boolean(dataRef.value.flags[name]?.value));
  };

  const useFeatureFlags = (): ComputedRef<
    Array<{ name: FlagName; value: boolean }>
  > => {
    const dataRef = useAbbyData();
    return computed(() =>
      (Object.keys(dataRef.value.flags) as Array<FlagName>).map((flagName) => ({
        name: flagName,
        value: dataRef.value.flags[flagName].value,
      }))
    );
  };

  const useRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): ComputedRef<RemoteConfigValueStringToType<Config>> => {
    const dataRef = useAbbyData();
    return computed(
      () =>
        dataRef.value.remoteConfig[remoteConfigName]
          ?.value as RemoteConfigValueStringToType<Config>
    );
  };

  const useRemoteConfigVariables = (): ComputedRef<
    Array<{
      name: RemoteConfigName;
      value: RemoteConfigValueStringToType<RemoteConfig[RemoteConfigName]>;
    }>
  > => {
    const dataRef = useAbbyData();
    return computed(
      () =>
        (Object.keys(dataRef.value.remoteConfig) as Array<RemoteConfigName>).map(
          (configName) => ({
            name: configName,
            value: dataRef.value.remoteConfig[configName].value,
          })
        ) as Array<{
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
    K extends keyof Tests,
    TestVariant extends Tests[K]["variants"][number],
    LookupValue = undefined,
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

  const withDevtools: withDevtoolsFunction = (factory, props) => {
    return defineComponent({
      name: "AbbyDevtools",
      setup() {
        let destroy: (() => void) | null = null;

        onMounted(() => {
          if (
            !props?.dangerouslyForceShow &&
            typeof process !== "undefined" &&
            process.env.NODE_ENV !== "development"
          ) {
            return;
          }

          destroy = factory.create({ ...props, abby });
        });

        onUnmounted(() => {
          destroy?.();
          destroy = null;
        });

        return () => null;
      },
    });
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
