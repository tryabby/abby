import { addPluginTemplate, defineNuxtModule } from "@nuxt/kit";
import type { Nuxt } from "@nuxt/schema";
import type {
  ABConfig,
  AbbyConfig,
  RemoteConfigValueString,
} from "@tryabby/core";

/**
 * Options for the `@tryabby/vue` Nuxt module. They are the same as the
 * `createAbby` config: pass them in `nuxt.config.ts` under the `abby` key.
 *
 * ```ts
 * // nuxt.config.ts
 * export default defineNuxtConfig({
 *   modules: ["@tryabby/vue/nuxt"],
 *   abby: {
 *     projectId: "123",
 *     currentEnvironment: process.env.NODE_ENV,
 *     environments: ["production", "development"],
 *     tests: { "test-abtest": { variants: ["control", "variant-a"] } },
 *     flags: ["newFeature"],
 *   },
 * });
 * ```
 *
 * The module registers a plugin that installs `AbbyPlugin` on the Vue app
 * and exposes the core instance as `$abby`. Variant resolution is
 * client-only (the first server render shows an empty variant, exactly like
 * the React integration), so there is no hydration mismatch. If you need
 * the variant on the server, fetch the project data in a server plugin and
 * pass it as `initialData` to `<AbbyProvider>` instead of using the module.
 */
export type AbbyNuxtModuleOptions = AbbyConfig<
  string,
  Record<string, ABConfig>,
  string[],
  string,
  Record<string, RemoteConfigValueString>
>;

export default defineNuxtModule<AbbyNuxtModuleOptions>({
  meta: {
    name: "@tryabby/vue",
    configKey: "abby",
  },
  setup(options: AbbyNuxtModuleOptions, nuxt: Nuxt) {
    nuxt.options.runtimeConfig.public.abby = options;

    addPluginTemplate({
      filename: "abby-vue-plugin.mjs",
      getContents: () => `
        import { createAbby } from "@tryabby/vue";

        export default defineNuxtPlugin((nuxtApp) => {
          const config = useRuntimeConfig().public.abby;
          const { AbbyPlugin, __abby__ } = createAbby(config);
          nuxtApp.vueApp.use(AbbyPlugin);
          return { provide: { abby: __abby__ } };
        });
      `,
    });
  },
});
