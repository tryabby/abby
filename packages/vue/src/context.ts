import {
  type ABConfig,
  Abby,
  type AbbyConfig,
  type RemoteConfigValueString,
  type RemoteConfigValueStringToType,
  type ValidatorType,
} from "@tryabby/core";
import {
  type AbbyDataResponse,
  AbbyEventType,
  HttpService,
} from "@tryabby/core";
import type { Infer } from "@tryabby/core/validation";
import {
  type ComputedRef,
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
  type AbbyDataRef = ShallowRef<AbbyProjectData | null>;

  // a fresh injection key for every createAbby() call, so multiple abby
  // instances in the same application don't interfere with each other
  const ABBY_DATA_KEY = Symbol("abbyData");

  const useAbbyData = (): AbbyDataRef => {
    const data = inject<AbbyDataRef | undefined>(ABBY_DATA_KEY);

    if (!data) {
      throw new Error(
        "useAbbyData must be used within an AbbyProvider. Wrap a parent component in <AbbyProvider> to fix this error."
      );
    }

    return data;
  };

  // we need to return the config as a const so that the types are narrowed
  const config = abbyConfig;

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
    const abbyData = useAbbyData();

    // always start with an empty string to avoid SSR mismatches,
    // because the server doesn't know which variant to render
    const selectedVariant = ref("");

    const ping = (variant: string) => {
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

    const syncVariant = () => {
      const newVariant =
        abbyData.value?.tests[name as unknown as TestName]?.selectedVariant;

      // should never be undefined after mount
      if (newVariant !== undefined) {
        selectedVariant.value = newVariant;
      }
    };

    onMounted(() => {
      syncVariant();
    });

    // react to new project data (initial fetch, devtools, ...)
    watch(abbyData, syncVariant);

    // ping the server whenever the selected variant becomes set or changes
    watch(selectedVariant, (newVariant) => {
      if (newVariant) {
        ping(newVariant);
      }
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

    const variant = computed<ABTestReturnValue<Lookup, TestVariant>>(() =>
      lookupObject
        ? lookupObject[selectedVariant.value as TestVariant]
        : // Typescript fails here. If we cast selectedVariant to TestVariant
          // it still assumes that it is a string. So we cast it to any instead
          (selectedVariant.value as any)
    );

    return {
      /**
       * This function can be called to indicate that something that
       * uses the selected variant has been rendered.
       * It will automatically send the selected variant to the server.
       */
      onAct,
      variant,
    };
  };

  const useFeatureFlag = (name: FlagName): ComputedRef<boolean> => {
    const abbyData = useAbbyData();
    return computed(() => {
      const storedValue = abbyData.value?.flags[name];
      if (storedValue === undefined) {
        // the flag was not (yet) part of the fetched project data -
        // fall back to the core, which resolves overrides, fallbacks
        // and default values
        return abby.getFeatureFlag(name);
      }
      return storedValue.value;
    });
  };

  /**
   * Returns an Array of all flags with their name and value
   */
  const useFeatureFlags = (): ComputedRef<
    Array<{ name: FlagName; value: boolean }>
  > => {
    const abbyData = useAbbyData();
    return computed(() => {
      const data = abbyData.value;
      if (!data) return [];
      return (Object.keys(data.flags) as Array<FlagName>).map((flagName) => ({
        name: flagName,
        value: data.flags[flagName].value,
      }));
    });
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
    const abbyData = useAbbyData();
    return computed(() => {
      const data = abbyData.value;
      if (!data) return [];
      return (Object.keys(data.remoteConfig) as Array<RemoteConfigName>).map(
        (configName) => ({
          name: configName,
          value: data.remoteConfig[configName].value,
        })
      ) as Array<{
        name: RemoteConfigName;
        value: RemoteConfigValueStringToType<RemoteConfig[RemoteConfigName]>;
      }>;
    });
  };

  const getFeatureFlagValue = (name: FlagName): boolean => {
    return abby.getFeatureFlag(name);
  };

  const useRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: T
  ): ComputedRef<RemoteConfigValueStringToType<Config>> => {
    const abbyData = useAbbyData();
    return computed(() => {
      const storedValue = abbyData.value?.remoteConfig[remoteConfigName];
      if (storedValue === undefined) {
        // the remote config variable was not (yet) part of the fetched
        // project data - fall back to the core, which resolves overrides,
        // fallbacks and default values
        return abby.getRemoteConfig(
          remoteConfigName
        ) as RemoteConfigValueStringToType<Config>;
      }
      return storedValue.value as RemoteConfigValueStringToType<Config>;
    });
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
    TestKey extends keyof Tests,
    TestVariant extends Tests[TestKey]["variants"][number],
    LookupValue,
    const Lookup extends
      | Record<TestVariant, LookupValue>
      | undefined = undefined,
  >(
    testName: TestKey,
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

  const AbbyProvider = defineComponent({
    name: "AbbyProvider",
    props: {
      initialData: {
        type: Object as PropType<AbbyDataResponse | undefined>,
        default: undefined,
      },
    },
    setup(props, { slots }) {
      const data = shallowRef<AbbyProjectData | null>(
        props.initialData ? abby.init(props.initialData) : abby.getProjectData()
      );

      // load the project data if it hasn't been passed in
      onMounted(() => {
        if (props.initialData) return;
        abby.loadProjectData().then((loadedData) => {
          if (loadedData) data.value = loadedData;
        });
      });

      // subscribe to changes in the project data
      const unsubscribe = abby.subscribe((newData) => {
        data.value = newData;
      });
      onUnmounted(unsubscribe);

      provide(ABBY_DATA_KEY, data);

      // render the children without a wrapper element
      return () => slots.default?.();
    },
  });

  return {
    useAbby,
    AbbyProvider,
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
