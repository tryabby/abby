import {
  Abby,
  AbbyEventType,
  HttpService,
  type ABConfig,
  type AbbyConfig,
  type AbbyDataResponse,
  type IStorageService,
  type RemoteConfigValue,
  type RemoteConfigValueString,
  type RemoteConfigValueStringToType,
  type StorageServiceOptions,
  type ValidatorType,
} from "@tryabby/core";
import type { Infer } from "@tryabby/core/validation";
import {
  computed,
  defineComponent,
  h,
  inject,
  ref,
  watch,
  type App,
  type ComputedRef,
  type InjectionKey,
  type Ref,
} from "vue";
import {
  FlagStorageService,
  RemoteConfigStorageService,
  TestStorageService,
} from "./StorageService";

export type { ABConfig, AbbyConfig, AbbyDataResponse, RemoteConfigValueString };

/**
 * Local (evaluated) project data, as returned by core's
 * `abby.getProjectData()` / `abby.init(...)`. This is the record-shaped
 * counterpart of the array-shaped {@link AbbyDataResponse} the API returns.
 */
export type ProjectData = {
  tests: Record<
    string,
    ABConfig & { weights?: Array<number>; selectedVariant?: string }
  >;
  flags: Record<string, { value: boolean }>;
  remoteConfig: Record<string, { value: RemoteConfigValue }>;
};

export interface AbbyState {
  abby: Abby<any, any, any, any, any, any, any>;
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
  RemoteConfigName extends Extract<keyof RemoteConfig, string>,
  Environments extends Array<string>,
  User extends Record<string, ValidatorType>,
> {
  // Core declares AbbyConfig<FlagName, Tests, Environments, RemoteConfigName,
  // RemoteConfig, User> — note this differs from the Abby class generic order.
  abbyConfig: AbbyConfig<
    FlagName,
    Tests,
    Environments,
    RemoteConfigName,
    RemoteConfig,
    User
  >;
  /**
   * Server-fetched project data in the API's array shape
   * (`{ tests: [{ name, weights }], flags: [...], remoteConfig: [...] }`),
   * e.g. for SSR hydration. It is handed to `abby.init(...)` as-is; the
   * evaluated result seeds the reactive state. When omitted, the plugin
   * loads project data on install (browser only).
   */
  initialData?: AbbyDataResponse;
  /**
   * Variants selected during server rendering, as returned by
   * `getInitialVariants()` on the server. `initialData` only carries test
   * weights, so without this the client could randomly select a different
   * variant than the one in the server-rendered markup. Pass the
   * server-selected variants here on the client so hydration matches.
   * A variant already persisted in the browser (sticky assignment from an
   * earlier visit) is never overwritten.
   */
  initialVariants?: Partial<Record<TestName, string>>;
}

// Vue's `Plugin` type is a union of object/function shapes, so an interface
// cannot extend it (TS2312). Declare the object-plugin shape directly; the
// returned object is still assignable to `Plugin` for `app.use(...)`.
export interface AbbyPlugin<
  FlagName extends string,
  TestName extends string,
  Tests extends Record<TestName, ABConfig>,
  RemoteConfig extends Record<RemoteConfigName, RemoteConfigValueString>,
  RemoteConfigName extends Extract<keyof RemoteConfig, string>,
  Environments extends Array<string>,
  User extends Record<string, ValidatorType>,
> {
  install(app: App): void;
  useAbby: (
    name: TestName,
    lookupObject?: Record<string, string>
  ) => { variant: ComputedRef<string>; onAct: () => void };
  useFeatureFlag: (name: FlagName) => ComputedRef<boolean>;
  useRemoteConfig: <K extends RemoteConfigName>(
    name: K
  ) => ComputedRef<RemoteConfigValueStringToType<RemoteConfig[K]>>;
  useFeatureFlags: () => ComputedRef<Record<FlagName, boolean>>;
  useRemoteConfigVariables: () => ComputedRef<
    Record<RemoteConfigName, RemoteConfigValue>
  >;
  getFeatureFlagValue: (name: FlagName) => boolean;
  getRemoteConfig: <K extends RemoteConfigName>(
    name: K
  ) => RemoteConfigValueStringToType<RemoteConfig[K]>;
  getABTestValue: (name: TestName) => string;
  /**
   * Currently selected variant per test, for SSR: serialize the result on
   * the server and pass it as `initialVariants` when creating the plugin
   * on the client, so hydration reuses the server-rendered variant.
   */
  getInitialVariants: () => Partial<Record<TestName, string>>;
  getVariants: (name: TestName) => string[];
  getABResetFunction: (name: TestName) => () => void;
  updateUserProperties: (
    user: Partial<{ -readonly [K in keyof User]: Infer<User[K]> }>
  ) => void;
  __abby__: Abby<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    Environments,
    User
  >;
}

export function createAbby<
  const FlagName extends string,
  const TestName extends string,
  const Tests extends Record<TestName, ABConfig>,
  const RemoteConfig extends Record<RemoteConfigName, RemoteConfigValueString>,
  const RemoteConfigName extends Extract<keyof RemoteConfig, string>,
  const Environments extends Array<string> = Array<string>,
  const User extends Record<string, ValidatorType> = Record<
    string,
    ValidatorType
  >,
>(
  options: CreateAbbyOptions<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    Environments,
    User
  >
): AbbyPlugin<
  FlagName,
  TestName,
  Tests,
  RemoteConfig,
  RemoteConfigName,
  Environments,
  User
> {
  const { initialData, initialVariants } = options;

  // Instance-local copy of the config: core mutates config.cookies
  // (stored consent, enableCookies) and its tests record (weights,
  // selectedVariant), so two plugin instances created from the same
  // config object would otherwise change each other's selection. The
  // same local copy is handed to core and used by every helper below;
  // the caller's object is never mutated. Only the parts core writes
  // to are cloned (functions like fetch / user validators are shared).
  const abbyConfig: CreateAbbyOptions<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    Environments,
    User
  >["abbyConfig"] = {
    ...options.abbyConfig,
    environments: [...options.abbyConfig.environments] as Environments,
    tests: options.abbyConfig.tests
      ? (Object.fromEntries(
          (
            Object.entries(options.abbyConfig.tests) as Array<
              [string, ABConfig]
            >
          ).map(([name, test]) => [
            name,
            { ...test, variants: [...test.variants] },
          ])
        ) as unknown as Tests)
      : options.abbyConfig.tests,
    flags: options.abbyConfig.flags
      ? [...options.abbyConfig.flags]
      : options.abbyConfig.flags,
    remoteConfig: options.abbyConfig.remoteConfig
      ? { ...options.abbyConfig.remoteConfig }
      : options.abbyConfig.remoteConfig,
    cookies: options.abbyConfig.cookies
      ? { ...options.abbyConfig.cookies }
      : options.abbyConfig.cookies,
    settings: options.abbyConfig.settings
      ? {
          ...options.abbyConfig.settings,
          flags: options.abbyConfig.settings.flags
            ? { ...options.abbyConfig.settings.flags }
            : options.abbyConfig.settings.flags,
          remoteConfig: options.abbyConfig.settings.remoteConfig
            ? { ...options.abbyConfig.settings.remoteConfig }
            : options.abbyConfig.settings.remoteConfig,
        }
      : options.abbyConfig.settings,
  };

  // Apply any stored cookie consent before adopting initialVariants or
  // evaluating initialData. Core reads consent in init() via
  // setLocalOverrides(document.cookie), but adoption happens before
  // init: without this, a stored opt-out with no assignment cookie yet
  // would still get a variant cookie written during adoption. Read
  // only the consent cookie here: a stale/malformed override cookie
  // must not abort plugin creation, and the remaining overrides are
  // applied by core init(). Mirror core's parseCookies semantics for
  // that one cookie -- names are URL-decoded before comparing and the
  // last match wins -- so an opt-out written with an encoded name
  // (%24 for $) is still recognized. Malformed %-escapes keep their
  // raw form instead of throwing.
  if (typeof document !== "undefined") {
    const consentName = `__abby__ab__${abbyConfig.projectId}_$_abcc_$`;
    const safeDecode = (value: string): string => {
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    };
    let consentValue: string | undefined;
    for (const part of document.cookie.split(";")) {
      const trimmed = part.trim();
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      if (safeDecode(trimmed.slice(0, eq)) !== consentName) continue;
      consentValue = safeDecode(trimmed.slice(eq + 1));
    }
    if (consentValue !== undefined) {
      abbyConfig.cookies = {
        ...abbyConfig.cookies,
        disableByDefault: consentValue !== "true",
      };
    }
  }

  const testStorage = new TestStorageService();
  const flagStorage = new FlagStorageService();
  const remoteConfigStorage = new RemoteConfigStorageService();

  // Core's Abby constructor expects PersistentStorage: get(key) and
  // set(key, value, options?). The storage services implement core's
  // IStorageService (projectId, key, value, options?), so bind the
  // projectId here, like @tryabby/react does. Cookie-consent handling
  // (cookies.disableByDefault / enableCookies) is core's job: it checks
  // the flag at write time, so no wrapper is needed here.
  const adaptStorage = (storage: IStorageService) => ({
    get: (key: string): string | null => {
      if (typeof window === "undefined") return null;
      return storage.get(abbyConfig.projectId, key);
    },
    set: (
      key: string,
      value: string,
      storageOptions?: StorageServiceOptions
    ): void => {
      if (typeof window === "undefined") return;
      storage.set(abbyConfig.projectId, key, value, storageOptions);
    },
  });

  const abby = new Abby<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    Environments,
    User
  >(
    abbyConfig,
    adaptStorage(testStorage),
    adaptStorage(flagStorage),
    adaptStorage(remoteConfigStorage)
  );

  const projectData = ref<ProjectData>(emptyProjectData());
  const ready = ref<boolean>(false);

  // Server-selected variants adopted while cookies are disabled are kept
  // in memory only, never persisted. useAbby / getABTestValue /
  // getInitialVariants consult this map so hydration still matches the
  // server-rendered markup for opted-out visitors.
  const seededVariants = ref<Record<string, string>>({});

  const cookiesDisabled = (): boolean =>
    abbyConfig.cookies?.disableByDefault === true;

  // The in-memory seeded variant for a test, if it should currently win:
  // cookies disabled and no persisted assignment. A persisted assignment
  // always wins and is never overwritten.
  const seededVariant = (name: TestName): string | undefined => {
    if (!cookiesDisabled()) return undefined;
    if (testStorage.get(abbyConfig.projectId, name) != null) return undefined;
    return seededVariants.value[name];
  };

  // Tests the caller explicitly seeded via initialVariants (valid
  // variants only), derived up front so resolution never depends on
  // adoption order. A seed may show before project data loads -- that
  // is its purpose -- while an unseeded persisted assignment stays
  // hidden until data is available (ready), so client setup renders
  // the same "" the server did instead of flipping markup during
  // hydration. ready is a ref, so computeds reading resolvedVariant
  // recompute when loading finishes.
  const explicitSeedNames = new Set<string>(
    initialVariants
      ? (Object.entries(initialVariants) as Array<[string, string | undefined]>)
          .filter(
            ([name, variant]) =>
              variant != null &&
              (
                abbyConfig.tests?.[name as TestName]?.variants as
                  | ReadonlyArray<string>
                  | undefined
              )?.includes(variant)
          )
          .map(([name]) => name)
      : []
  );
  const persistedVariant = (name: TestName): string | null =>
    ready.value || explicitSeedNames.has(name)
      ? testStorage.get(abbyConfig.projectId, name)
      : null;

  // Single resolution order for every accessor: an explicit local
  // override (__abby__.updateLocalVariant, never persisted while
  // opted out) beats the adopted seed; the seed beats core's own pick
  // while cookies are disabled; a persisted assignment (once data is
  // available, or for an explicitly seeded test) beats possibly stale
  // projectData (e.g. right after enableCookies()).
  const resolvedVariant = (name: TestName): string =>
    abby.getLocalVariant(name) ??
    seededVariant(name) ??
    persistedVariant(name) ??
    projectData.value.tests[name]?.selectedVariant ??
    "";

  if (initialVariants) {
    // Adopt the server-selected variants before init() evaluates the data,
    // so getTestVariant() finds them persisted instead of rolling a new
    // random variant that would not match the server-rendered markup.
    // Never overwrite a variant already persisted in this browser: that
    // sticky assignment from an earlier visit wins.
    //
    // Persist directly through storage instead of abby.updateLocalVariant:
    // that also records a core testOverride, which development reads first
    // and a cookie-only reset cannot clear. With cookies disabled (stored
    // opt-out or cookies.disableByDefault) nothing is persisted at all;
    // the selection lives in seededVariants for this page load only. Note
    // granting consent later via __abby__.enableCookies() persists core's
    // own selection, not the seeded one; core notifies subscribers, so
    // the accessors refresh to the persisted selection without a reload,
    // but the variant can flip at that point.
    for (const [name, variant] of Object.entries(initialVariants) as Array<
      [string, string | undefined]
    >) {
      if (!variant) continue;
      const test = abbyConfig.tests?.[name as TestName];
      if (!test || !(test.variants as ReadonlyArray<string>).includes(variant))
        continue;
      if (testStorage.get(abbyConfig.projectId, name) != null) continue;
      if (cookiesDisabled()) {
        seededVariants.value[name as TestName] = variant;
      } else {
        testStorage.set(abbyConfig.projectId, name, variant, {
          expiresInDays: abbyConfig.cookies?.expiresInDays,
        });
      }
    }
  }

  if (initialData) {
    // init() evaluates the array-shaped response (rules, stored variants,
    // local overrides) and returns the record-shaped local data.
    projectData.value = abby.init(initialData) as ProjectData;
    ready.value = true;
  }

  const state: AbbyState = { abby, projectData, ready };

  // Core's getRemoteConfig throws when the key is absent from its internal
  // data (e.g. init() received a response without that key) and no
  // fallback/default value is configured. Guard it and fall back to the
  // type default core itself seeds in its constructor.
  const coreRemoteConfigValue = (name: RemoteConfigName): RemoteConfigValue => {
    try {
      return abby.getRemoteConfig(name);
    } catch {
      switch (abbyConfig.remoteConfig?.[name]) {
        case "Number":
          return 0;
        case "JSON":
          return {};
        default:
          return "";
      }
    }
  };

  const syncFromAbby = () => {
    projectData.value = abby.getProjectData() as ProjectData;
  };

  // Kept for compatibility with the first version of this package, where
  // loading/subscribing happened in the provider. `install` now does both,
  // so the provider is only a marker component and is not required.
  const AbbyProvider = defineComponent({
    name: "AbbyProvider",
    setup() {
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

    const rawVariant = computed<string>(() => {
      // Touch the reactive sources resolvedVariant reads indirectly
      // (projectData via ctx, seededVariants) so core notifications
      // (updateLocalVariant, enableCookies, ...) recompute this.
      void ctx.projectData.value;
      return resolvedVariant(name);
    });

    const variant = computed<string>(() => {
      const selected = rawVariant.value;
      if (!selected) return "";
      if (lookupObject && selected in lookupObject) {
        return lookupObject[selected];
      }
      return selected;
    });

    // PING/ACT always carry the raw variant name, never the lookup label:
    // the server groups events by selectedVariant.
    watch(
      rawVariant,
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
      const value = rawVariant.value;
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
      () =>
        // Entry missing (not loaded yet, or absent from the response):
        // fall back to core, which knows fallbackValues / defaultValue /
        // dev overrides, instead of hard-coding false.
        ctx.projectData.value.flags[name]?.value ??
        abby.getFeatureFlag(name) ??
        false
    );
  };

  const useRemoteConfig = <K extends RemoteConfigName>(
    name: K
  ): ComputedRef<RemoteConfigValueStringToType<RemoteConfig[K]>> => {
    const ctx = useAbbyContext();
    return computed(() => {
      const entry = ctx.projectData.value.remoteConfig[name];
      // Until project data has loaded the reactive entry is missing; fall
      // back to core, which seeds configured defaults in its constructor,
      // so the declared non-nullable type holds from the first render.
      // (Seeding from abby.getProjectData() instead would also select test
      // variants before their weights arrive.)
      return (
        entry ? entry.value : coreRemoteConfigValue(name)
      ) as RemoteConfigValueStringToType<RemoteConfig[K]>;
    });
  };

  const useFeatureFlags = (): ComputedRef<Record<FlagName, boolean>> => {
    const ctx = useAbbyContext();
    return computed<Record<FlagName, boolean>>(() => {
      const out = {} as Record<FlagName, boolean>;
      // Configured flags are present from the start (core fallback when
      // the response has no entry for them, including an empty flags
      // response), then loaded entries take over.
      for (const key of abbyConfig.flags ?? []) {
        const entry = ctx.projectData.value.flags[key];
        out[key] = entry ? entry.value : (abby.getFeatureFlag(key) ?? false);
      }
      for (const [key, entry] of Object.entries(ctx.projectData.value.flags)) {
        out[key as FlagName] = entry.value;
      }
      return out;
    });
  };

  const useRemoteConfigVariables = (): ComputedRef<
    Record<RemoteConfigName, RemoteConfigValue>
  > => {
    const ctx = useAbbyContext();
    return computed<Record<RemoteConfigName, RemoteConfigValue>>(() => {
      const out = {} as Record<RemoteConfigName, RemoteConfigValue>;
      // Configured keys start at core's defaults until data loads (see
      // useRemoteConfig), then the loaded entries take over.
      for (const key of Object.keys(abbyConfig.remoteConfig ?? {})) {
        const entry = ctx.projectData.value.remoteConfig[key];
        out[key as RemoteConfigName] = entry
          ? entry.value
          : coreRemoteConfigValue(key as RemoteConfigName);
      }
      for (const [key, entry] of Object.entries(
        ctx.projectData.value.remoteConfig
      )) {
        out[key as RemoteConfigName] = entry.value;
      }
      return out;
    });
  };

  const getFeatureFlagValue = (name: FlagName): boolean =>
    projectData.value.flags[name]?.value ?? abby.getFeatureFlag(name) ?? false;

  const getRemoteConfig = <K extends RemoteConfigName>(
    name: K
  ): RemoteConfigValueStringToType<RemoteConfig[K]> => {
    const entry = projectData.value.remoteConfig[name];
    // Same core-default fallback as useRemoteConfig while data loads.
    return (
      entry ? entry.value : coreRemoteConfigValue(name)
    ) as RemoteConfigValueStringToType<RemoteConfig[K]>;
  };

  const getABTestValue = (name: TestName): string => resolvedVariant(name);

  const getInitialVariants = (): Partial<Record<TestName, string>> => {
    const out: Partial<Record<TestName, string>> = {};
    // Enumerate seeded tests as well as loaded ones: a seeded variant
    // must be serializable even when projectData has no entry for the
    // test yet (empty/partial response, data not loaded).
    const names = new Set<string>([
      ...Object.keys(seededVariants.value),
      ...Object.keys(projectData.value.tests),
    ]);
    for (const name of names) {
      const selected = resolvedVariant(name as TestName);
      if (selected) {
        out[name as TestName] = selected;
      }
    }
    return out;
  };

  const getVariants = (name: TestName): string[] => {
    const test = abbyConfig.tests?.[name];
    if (!test) return [];
    // ABConfig.variants is a ReadonlyArray; hand out a mutable copy.
    return [...test.variants];
  };

  const getABResetFunction = (name: TestName): (() => void) => {
    return () => {
      // Clear every layer that can hold the assignment: the in-memory
      // seeded variant, core's dev testOverride (recorded by
      // updateLocalVariant / setLocalOverrides, read first in
      // development), and the persisted cookie. Deleting only the cookie
      // left the override winning, so repeated resets changed nothing.
      delete seededVariants.value[name];
      abby.clearLocalVariant(name);
      testStorage.remove(abbyConfig.projectId, name);
      syncFromAbby();
    };
  };

  const updateUserProperties = (
    user: Partial<{ -readonly [K in keyof User]: Infer<User[K]> }>
  ): void => {
    // Core notifies subscribers after re-evaluating rules; the install-time
    // subscription refreshes projectData. Sync explicitly as well so the
    // accessors are current even before/without install.
    abby.updateUserProperties(user);
    syncFromAbby();
  };

  let unsubscribe: (() => void) | undefined;
  let installCount = 0;
  let loadStarted = false;

  const plugin: AbbyPlugin<
    FlagName,
    TestName,
    Tests,
    RemoteConfig,
    RemoteConfigName,
    Environments,
    User
  > = {
    install(app: App) {
      app.provide(ABBY_INJECTION_KEY, state);
      app.component("AbbyProvider", AbbyProvider);

      installCount += 1;
      if (installCount === 1) {
        // Subscribe here, not in AbbyProvider: the documented setup is
        // only `app.use(abby)`, and core notifies on updateUserProperties /
        // updateFlag / updateRemoteConfig / updateLocalVariant / init.
        unsubscribe = abby.subscribe((data) => {
          projectData.value = data as ProjectData;
        });

        if (!initialData && typeof window !== "undefined" && !loadStarted) {
          loadStarted = true;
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
      }

      const originalUnmount = app.unmount.bind(app);
      app.unmount = () => {
        installCount = Math.max(0, installCount - 1);
        if (installCount === 0 && unsubscribe) {
          unsubscribe();
          unsubscribe = undefined;
        }
        originalUnmount();
      };
    },
    useAbby,
    useFeatureFlag,
    useRemoteConfig,
    useFeatureFlags,
    useRemoteConfigVariables,
    getFeatureFlagValue,
    getRemoteConfig,
    getABTestValue,
    getInitialVariants,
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
export type { IStorageService as StorageService } from "@tryabby/core";
