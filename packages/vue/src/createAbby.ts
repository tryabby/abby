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
  type Component,
  type ComputedRef,
  type InjectionKey,
  type MaybeRefOrGetter,
  type PropType,
  type ShallowRef,
  computed,
  defineComponent,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  toValue,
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
) => Component;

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
  type AbbyState = ShallowRef<AbbyProjectData>;

  // we need to return the config as a const so that the types are narrowed
  const config = abbyConfig;

  const AbbyKey: InjectionKey<AbbyState> = Symbol("tryabby");

  /**
   * Creates the reactive state that is provided to all composables.
   * `start` subscribes to updates (and loads the project data if no initial
   * data was passed in). It must only be called on the client, `stop`
   * removes the subscription again.
   */
  const createState = (initialData?: AbbyDataResponse) => {
    const state: AbbyState = shallowRef(
      initialData ? abby.init(initialData) : abby.getProjectData()
    );
    let unsubscribe: (() => void) | undefined;
    let started = false;

    const start = () => {
      if (started) return;
      started = true;
      unsubscribe = abby.subscribe((data) => {
        state.value = data;
      });
      if (!initialData) {
        abby.loadProjectData().then((data) => {
          if (data) state.value = data;
        });
      }
    };

    const stop = () => {
      unsubscribe?.();
      unsubscribe = undefined;
      started = false;
    };

    return { state, start, stop };
  };

  const useAbbyData = () => {
    const data = inject(AbbyKey, null);

    if (!data) {
      throw new Error(
        "useAbbyData must be used within an AbbyProvider or after installing the AbbyPlugin. Wrap a parent component in <AbbyProvider> or call app.use(AbbyPlugin) to fix this error."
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
    name: MaybeRefOrGetter<K>,
    lookupObject?: Lookup
  ): {
    variant: ComputedRef<ABTestReturnValue<Lookup, TestVariant>>;
    onAct: () => void;
  } => {
    const data = useAbbyData();

    // always resolve to an empty string until the component is mounted to
    // avoid SSR hydration mismatches, the server doesn't know which variant
    // to render
    const isMounted = ref(false);
    onMounted(() => {
      isMounted.value = true;
    });

    const selectedVariant = computed(() => {
      if (!isMounted.value) return "";
      return (
        data.value.tests[toValue(name) as unknown as TestName]
          ?.selectedVariant ?? ""
      );
    });

    // ping whenever the variant (or the test) changes
    watch(
      [() => toValue(name), selectedVariant],
      ([testName, variant]) => {
        if (!testName || !variant) return;

        HttpService.sendData({
          url: config.apiUrl,
          type: AbbyEventType.PING,
          data: {
            projectId: config.projectId,
            selectedVariant: variant,
            testName: testName as string,
          },
        });
      },
      { immediate: true }
    );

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
          testName: toValue(name) as string,
        },
      });
    };

    return {
      onAct,
      variant: computed(() =>
        lookupObject
          ? lookupObject[selectedVariant.value as TestVariant]
          : // Typescript fails here. If we cast selectedVariant to TestVariant
            // it still assumes that it is a string. So we cast it to any instead
            (selectedVariant.value as any)
      ),
    };
  };

  const useFeatureFlag = (name: MaybeRefOrGetter<FlagName>) => {
    const data = useAbbyData();
    return computed(() => data.value.flags[toValue(name)].value);
  };

  /**
   * Returns a computed Array of all flags with their name and value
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

  /**
   * Returns a computed Array of all remote config variables with their name and value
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

  const useRemoteConfig = <
    T extends RemoteConfigName,
    Config extends RemoteConfig[T],
  >(
    remoteConfigName: MaybeRefOrGetter<T>
  ): ComputedRef<RemoteConfigValueStringToType<Config>> => {
    const data = useAbbyData();
    return computed(
      () =>
        data.value.remoteConfig[toValue(remoteConfigName)]
          .value as RemoteConfigValueStringToType<Config>
    );
  };

  /**
   * Provider component. Wrap a part of your component tree in it to make the
   * Abby composables available to all descendants.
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
      const { state, start, stop } = createState(props.initialData);
      provide(AbbyKey, state);

      // subscriptions and data loading only happen on the client
      onMounted(start);
      onBeforeUnmount(stop);

      return () => slots.default?.();
    },
  });

  /**
   * Vue plugin. Use it via `app.use(AbbyPlugin)` (also works in a Nuxt plugin
   * with `nuxtApp.vueApp.use(AbbyPlugin)`).
   */
  const AbbyPlugin = {
    install(app: App, options?: { initialData?: AbbyDataResponse }) {
      const { state, start, stop } = createState(options?.initialData);
      app.provide(AbbyKey, state);

      if (typeof window === "undefined") return;

      start();
      const originalUnmount = app.unmount.bind(app);
      app.unmount = () => {
        stop();
        originalUnmount();
      };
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

  const withDevtools: withDevtoolsFunction = (factory, props) => {
    return defineComponent({
      name: "AbbyDevtools",
      setup() {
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
