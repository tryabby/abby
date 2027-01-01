import {
  Abby,
  AbbyEventType,
  HttpService,
  type ABConfig,
  type AbbyConfig,
  type RemoteConfigValueString,
} from "@tryabby/core";
import {
  computed,
  defineComponent,
  h,
  inject,
  onMounted,
  onUnmounted,
  provide,
  ref,
  watch,
  type App,
  type ComputedRef,
  type InjectionKey,
  type Plugin,
  type Ref,
} from "vue";
import {
  FlagStorageService,
  RemoteConfigStorageService,
  TestStorageService,
  withDisableByDefault,
} from "./StorageService";

export type { ABConfig, AbbyConfig, RemoteConfigValueString };

export type ProjectData = {
  tests: Record<string, { selectedVariant: string }>;
  flags: Record<string, { value: boolean }>;
  remoteConfig: Record<string, { value: string }>;
};

export interface AbbyState {
  abby: Abby<any, any, any, any, any, any>;
  projectData: Ref<ProjectData>;
  ready: Ref<boolean>;
}

export const ABBY_INJECTION_KEY: InjectionKey<AbbyState> = Symbol("abby");

const emptyProjectData = (): ProjectData => ({
  tests: {},
  flags: {},
  remoteConfig: {},
});

export interface CreateAbbyOptions<
  FlagName extends string,
  TestName extends string,
  Tests extends Record<TestName, ABConfig>,
  RemoteConfig extends Record<RemoteConfigName, RemoteConfigValueString>,
  RemoteConfigName extends string,
  User extends Record<string, unknown>,
> {
  abbyConfig: AbbyConfig<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    User
  >;
  initialData?: ProjectData;
}

export interface AbbyPlugin<
  FlagName extends string,
  TestName extends string,
  Tests extends Record<TestName, ABConfig>,
  RemoteConfig extends Record<RemoteConfigName, RemoteConfigValueString>,
  RemoteConfigName extends string,
  User extends Record<string, unknown>,
> extends Plugin {
  useAbby: (
    name: TestName,
    lookupObject?: Record<string, string>
  ) => { variant: ComputedRef<string>; onAct: () => void };
  useFeatureFlag: (name: FlagName) => ComputedRef<boolean>;
  useRemoteConfig: <K extends RemoteConfigName>(
    name: K
  ) => ComputedRef<RemoteConfig[K]>;
  useFeatureFlags: () => ComputedRef<Record<FlagName, boolean>>;
  useRemoteConfigVariables: () => ComputedRef<Record<RemoteConfigName, string>>;
  getFeatureFlagValue: (name: FlagName) => boolean;
  getRemoteConfig: <K extends RemoteConfigName>(name: K) => RemoteConfig[K];
  getABTestValue: (name: TestName) => string;
  getVariants: (name: TestName) => string[];
  getABResetFunction: (name: TestName) => () => void;
  updateUserProperties: (user: User) => void;
  __abby__: Abby<any, any, any, any, any, any>;
}

export function createAbby<
  FlagName extends string,
  TestName extends string,
  Tests extends Record<TestName, ABConfig>,
  RemoteConfig extends Record<RemoteConfigName, RemoteConfigValueString>,
  RemoteConfigName extends string,
  User extends Record<string, unknown> = Record<string, unknown>,
>(
  options: CreateAbbyOptions<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    User
  >
): AbbyPlugin<
  FlagName,
  TestName,
  Tests,
  RemoteConfig,
  RemoteConfigName,
  User
> {
  const { abbyConfig, initialData } = options;

  const disableCookies = Boolean(abbyConfig.cookies?.disableByDefault);

  const testStorage = withDisableByDefault(
    new TestStorageService(),
    disableCookies
  );
  const flagStorage = new FlagStorageService();
  const remoteConfigStorage = new RemoteConfigStorageService();

  const abby = new Abby(
    abbyConfig,
    testStorage,
    flagStorage,
    remoteConfigStorage
  );

  const projectData = ref<ProjectData>(initialData ?? emptyProjectData());
  const ready = ref<boolean>(Boolean(initialData));

  if (initialData) {
    abby.init(initialData);
  }

  const state: AbbyState = { abby, projectData, ready };

  const syncFromAbby = () => {
    const data = abby.getProjectData() as ProjectData;
    projectData.value = data ?? emptyProjectData();
  };

  const AbbyProvider = defineComponent({
    name: "AbbyProvider",
    setup() {
      let unsubscribe: (() => void) | undefined;

      onMounted(async () => {
        if (!initialData) {
          try {
            await abby.loadProjectData();
          } catch {
            // network failures should not break the app
          }
        }
        syncFromAbby();
        ready.value = true;
        unsubscribe = abby.subscribe(() => {
          syncFromAbby();
        });
      });

      onUnmounted(() => {
        if (unsubscribe) unsubscribe();
      });

      return () => h("span", { style: { display: "none" } });
    },
  });

  const useAbbyContext = (): AbbyState => {
    const ctx = inject(ABBY_INJECTION_KEY, null);
    if (!ctx) {
      throw new Error(
        "[@tryabby/vue] No Abby context found. Did you install the plugin with app.use(abby)?"
      );
    }
    return ctx;
  };

  const useAbby = (
    name: TestName,
    lookupObject?: Record<string, string>
  ): { variant: ComputedRef<string>; onAct: () => void } => {
    const ctx = useAbbyContext();

    const variant = computed<string>(() => {
      const selected = ctx.projectData.value.tests[name]?.selectedVariant;
      if (!selected) return "";
      if (lookupObject && selected in lookupObject) {
        return lookupObject[selected];
      }
      return selected;
    });

    watch(
      variant,
      (value) => {
        if (!value) return;
        HttpService.sendData({
          url: abbyConfig.apiUrl,
          type: AbbyEventType.PING,
          data: {
            projectId: abbyConfig.projectId,
            selectedVariant: value,
            testName: name,
          },
        });
      },
      { immediate: true }
    );

    const onAct = () => {
      const value = variant.value;
      if (!value) return;
      HttpService.sendData({
        url: abbyConfig.apiUrl,
        type: AbbyEventType.ACT,
        data: {
          projectId: abbyConfig.projectId,
          selectedVariant: value,
          testName: name,
        },
      });
    };

    return { variant, onAct };
  };

  const useFeatureFlag = (name: FlagName): ComputedRef<boolean> => {
    const ctx = useAbbyContext();
    return computed<boolean>(
      () => ctx.projectData.value.flags[name]?.value ?? false
    );
  };

  const useRemoteConfig = <K extends RemoteConfigName>(
    name: K
  ): ComputedRef<RemoteConfig[K]> => {
    const ctx = useAbbyContext();
    return computed<RemoteConfig[K]>(
      () => ctx.projectData.value.remoteConfig[name]?.value as RemoteConfig[K]
    );
  };

  const useFeatureFlags = (): ComputedRef<Record<FlagName, boolean>> => {
    const ctx = useAbbyContext();
    return computed<Record<FlagName, boolean>>(() => {
      const out = {} as Record<FlagName, boolean>;
      for (const [key, entry] of Object.entries(
        ctx.projectData.value.flags
      )) {
        out[key as FlagName] = entry.value;
      }
      return out;
    });
  };

  const useRemoteConfigVariables = (): ComputedRef<
    Record<RemoteConfigName, string>
  > => {
    const ctx = useAbbyContext();
    return computed<Record<RemoteConfigName, string>>(() => {
      const out = {} as Record<RemoteConfigName, string>;
      for (const [key, entry] of Object.entries(
        ctx.projectData.value.remoteConfig
      )) {
        out[key as RemoteConfigName] = entry.value;
      }
      return out;
    });
  };

  const getFeatureFlagValue = (name: FlagName): boolean =>
    projectData.value.flags[name]?.value ?? false;

  const getRemoteConfig = <K extends RemoteConfigName>(
    name: K
  ): RemoteConfig[K] =>
    projectData.value.remoteConfig[name]?.value as RemoteConfig[K];

  const getABTestValue = (name: TestName): string =>
    projectData.value.tests[name]?.selectedVariant ?? "";

  const getVariants = (name: TestName): string[] => {
    const test = abbyConfig.tests?.[name];
    if (!test) return [];
    return test.variants ?? [];
  };

  const getABResetFunction = (name: TestName): (() => void) => {
    return () => {
      testStorage.remove(abbyConfig.projectId, name);
      syncFromAbby();
    };
  };

  const updateUserProperties = (user: User): void => {
    abby.updateUserProperties(user);
  };

  const plugin: AbbyPlugin<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    User
  > = {
    install(app: App) {
      app.provide(ABBY_INJECTION_KEY, state);
      app.component("AbbyProvider", AbbyProvider);
      if (!initialData && typeof window !== "undefined") {
        abby
          .loadProjectData()
          .catch(() => {
            // network failures should not break the app
          })
          .finally(() => {
            syncFromAbby();
            ready.value = true;
          });
      }
    },
    useAbby,
    useFeatureFlag,
    useRemoteConfig,
    useFeatureFlags,
    useRemoteConfigVariables,
    getFeatureFlagValue,
    getRemoteConfig,
    getABTestValue,
    getVariants,
    getABResetFunction,
    updateUserProperties,
    __abby__: abby,
  };

  return plugin;
}

export {
  FlagStorageService,
  RemoteConfigStorageService,
  TestStorageService,
} from "./StorageService";
export type { StorageService } from "./StorageService";
