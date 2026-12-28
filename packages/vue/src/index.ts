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
  getABStorageKey,
} from "@tryabby/core";
import Cookie from "js-cookie";
import {
  type App,
  type InjectionKey,
  computed,
  getCurrentInstance,
  inject,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  shallowRef,
  watch,
} from "vue";

export { type ABConfig, type AbbyConfig, defineConfig } from "@tryabby/core";

export interface AbbyOptions {
  initialData?: AbbyDataResponse;
}

export function createAbby<
  const Flag extends string,
  const Tests extends Record<string, ABConfig>,
  const Remote extends Record<string, RemoteConfigValueString>,
  const User extends Record<string, ValidatorType> = Record<
    string,
    ValidatorType
  >,
>(
  config: AbbyConfig<
    Flag,
    Tests,
    string[],
    Extract<keyof Remote, string>,
    Remote,
    User
  >
) {
  type Test = Extract<keyof Tests, string>;
  type Setting = Extract<keyof Remote, string>;
  type Variant<K extends Test> = Tests[K]["variants"][number];

  function createContext(app: App, { initialData }: AbbyOptions) {
    // Core writes weights and selected variants into the tests object.
    // A shared plugin must not pass those writes between SSR requests.
    const options = {
      ...config,
      tests: config.tests && { ...config.tests },
      cookies: { ...config.cookies },
    };
    let disposed = false;
    const cache = new Map<string, string>();
    const client = new Abby<Flag, Test, Tests, Remote, Setting, string[], User>(
      options,
      {
        get(key) {
          if (disposed || options.cookies.disableByDefault) return null;
          const saved =
            cache.get(key) ??
            (typeof document === "undefined"
              ? undefined
              : Cookie.get(getABStorageKey(config.projectId, key)));
          return saved && options.tests?.[key]?.variants.includes(saved)
            ? saved
            : null;
        },
        set(key, value, storage?: StorageServiceOptions) {
          // A request can finish after its app was replaced.
          if (disposed) return;
          cache.set(key, value);
          if (typeof document !== "undefined") {
            Cookie.set(getABStorageKey(config.projectId, key), value, {
              expires: storage?.expiresInDays ?? 365,
            });
          }
        },
      }
    );

    // A single live subscription per app. The client mutates nested data in
    // place, so replace the outer snapshot on each notification.
    const state = shallowRef({
      client,
      data: initialData ? client.init(initialData) : undefined,
    });
    let stop: (() => void) | undefined;
    // Async setup may start a request before any consumer mounts.
    app.onUnmount(() => {
      disposed = true;
      stop?.();
    });
    function start() {
      if (disposed || stop) return;
      stop = client.subscribe((data) => {
        state.value = { client, data };
      });
      if (initialData) {
        // Setup may have changed the assignment before we subscribed.
        state.value = { client, data: client.getProjectData() };
      } else {
        void client.loadProjectData().then((data) => {
          if (!disposed && !data && !state.value.data) {
            state.value = { client, data: client.getProjectData() };
          }
        });
      }
    }

    return {
      state,
      start,
      exposures: new Map<Test, { count: number; last?: string }>(),
    };
  }

  const key: InjectionKey<ReturnType<typeof createContext>> = Symbol("Abby");
  function install(app: App, options: AbbyOptions = {}) {
    app.provide(key, createContext(app, options));
  }
  function useContext() {
    const ctx = inject(key);
    if (!ctx)
      throw new Error(
        "Install Abby with app.use(abby) before using its composables."
      );
    onMounted(ctx.start);
    return ctx;
  }
  // Core accepts a union of all setting values. Tie each update to its key.
  type Client = Abby<Flag, Test, Tests, Remote, Setting, string[], User>;
  function useAbbyClient(): Omit<Client, "updateRemoteConfig"> & {
    updateRemoteConfig<K extends Setting>(
      name: K,
      value: RemoteConfigValueStringToType<Remote[K]>
    ): void;
  } {
    return useContext().state.value.client;
  }
  function useFeatureFlag(name: Flag) {
    const { state } = useContext();
    return computed(() => state.value.client.getFeatureFlag(name));
  }
  function useRemoteConfig<K extends Setting>(name: K) {
    const { state } = useContext();
    return computed(() => state.value.client.getRemoteConfig(name));
  }

  function useAbby<
    K extends Test,
    const Lookup extends Record<Variant<K>, unknown> | undefined = undefined,
  >(name: K, lookup?: Lookup) {
    type Selected = Lookup extends undefined
      ? Variant<K>
      : NonNullable<Lookup>[Variant<K>];
    const { state, exposures } = useContext();
    // KeepAlive pauses tracking, but cached readers still need the assignment.
    const mounted = ref(false);
    const active = ref(false);
    const selected = computed(() => {
      if (!mounted.value) return;
      const value = state.value.data?.tests[name]?.selectedVariant;
      if (
        value !== undefined &&
        config.tests?.[name].variants.includes(value)
      ) {
        return value as Variant<K>;
      }
    });

    const variant = computed<Selected | undefined>(() => {
      const value = selected.value;
      if (value === undefined) return;
      return (lookup ? lookup[value] : value) as Selected;
    });

    let visible: string | undefined;
    function send(type: AbbyEventType) {
      if (visible === undefined) return;
      HttpService.sendData({
        url: config.apiUrl,
        type,
        data: {
          projectId: config.projectId,
          testName: name,
          selectedVariant: visible,
        },
      });
    }

    let registered = false;
    function deactivate() {
      active.value = false;
      visible = undefined;
      if (!registered) return;
      registered = false;
      const entry = exposures.get(name);
      if (entry && --entry.count === 0) exposures.delete(name);
    }
    onMounted(() => {
      mounted.value = true;
      // A cached tree can mount new descendants after deactivation. Vue
      // checks ancestors for activation hooks, but not for mount hooks.
      for (let vm = getCurrentInstance(); vm; vm = vm.parent) {
        if (vm.isDeactivated) return;
      }
      active.value = true;
    });
    onActivated(() => {
      active.value = true;
    });
    onDeactivated(deactivate);
    onScopeDispose(() => {
      mounted.value = false;
      deactivate();
    });

    // ACT must describe what was rendered, even if core just selected
    // another variant and Vue has not yet updated the DOM.
    watch(
      [selected, active],
      ([value, isActive]) => {
        // The hidden page must not clear a visible peer's last impression.
        if (!isActive) return;
        visible = value;
        // Register after outgoing pages deactivate. Otherwise swapping two
        // cached consumers can depend on their order in the component tree.
        const entry = exposures.get(name) ?? { count: 0 };
        if (!registered) {
          registered = true;
          entry.count++;
          exposures.set(name, entry);
        }
        if (entry.last !== value) {
          entry.last = value;
          send(AbbyEventType.PING);
        }
      },
      { flush: "post" }
    );
    return { variant, onAct: () => send(AbbyEventType.ACT) };
  }

  return { install, useAbbyClient, useAbby, useFeatureFlag, useRemoteConfig };
}
