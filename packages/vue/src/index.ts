import { Abby, type AbbyConfig, type RemoteConfigValueStringToType } from "@tryabby/core";
import { inject, provide, ref, onMounted, type InjectionKey, type Ref } from "vue";

const ABBY_SYMBOL: InjectionKey<Abby<any, any, any, any>> = Symbol("abby");

export function createAbby<
  TKey extends string = string,
  TTests extends Record<string, { variants: readonly string[] }> = Record<string, { variants: readonly string[] }>,
  TFlags extends readonly string[] = readonly string[],
  TRemoteConfig extends Record<string, "String" | "Number" | "JSON"> = Record<string, "String" | "Number" | "JSON">
>(config: AbbyConfig<TKey, TTests, TFlags, TRemoteConfig>) {
  const abby = new Abby(config);

  const AbbyProvider = {
    name: "AbbyProvider",
    setup(_props: any, { slots }: any) {
      provide(ABBY_SYMBOL, abby);
      return () => slots.default?.();
    },
  };

  function useAbby<T extends keyof TTests>(
    testName: T,
    lookup?: Record<TTests[T]["variants"][number], any>
  ) {
    const abbyInstance = inject(ABBY_SYMBOL);
    if (!abbyInstance) {
      throw new Error("useAbby must be used within an AbbyProvider");
    }

    const variant = ref(abbyInstance.getTestVariant(testName as string));

    if (lookup) {
      variant.value = lookup[variant.value as TTests[T]["variants"][number]];
    }

    onMounted(() => {
      // Abby core handles the pinging and persistence
    });

    const onAct = () => {
      abbyInstance.onAct(testName as string);
    };

    return {
      variant: variant as Ref<typeof lookup extends undefined ? TTests[T]["variants"][number] : typeof lookup[TTests[T]["variants"][number]]>,
      onAct,
    };
  }

  function useFeatureFlag<F extends TFlags[number]>(flagName: F): Ref<boolean> {
    const abbyInstance = inject(ABBY_SYMBOL);
    if (!abbyInstance) {
      throw new Error("useFeatureFlag must be used within an AbbyProvider");
    }

    const isEnabled = ref(abbyInstance.getFeatureFlag(flagName));

    return isEnabled;
  }

  function useRemoteConfig<R extends keyof TRemoteConfig>(
    remoteConfigName: R
  ): Ref<RemoteConfigValueStringToType<TRemoteConfig[R]>> {
    const abbyInstance = inject(ABBY_SYMBOL);
    if (!abbyInstance) {
      throw new Error("useRemoteConfig must be used within an AbbyProvider");
    }

    const value = ref(abbyInstance.getRemoteConfig(remoteConfigName as string));

    return value as Ref<RemoteConfigValueStringToType<TRemoteConfig[R]>>;
  }

  return {
    AbbyProvider,
    useAbby,
    useFeatureFlag,
    useRemoteConfig,
    getVariants: abby.getVariants.bind(abby),
    getFeatureFlagValue: abby.getFeatureFlag.bind(abby),
    getABTestValue: abby.getTestVariant.bind(abby),
    getRemoteConfigValue: abby.getRemoteConfig.bind(abby),
    updateUserProperties: abby.updateUserProperties.bind(abby),
  };
}