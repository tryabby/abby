# @tryabby/vue

Vue 3 (and Nuxt) integration for [Abby](https://www.tryabby.com): A/B tests, feature flags and remote config with full type inference.

```ts
import { createAbby } from "@tryabby/vue";

export const { AbbyPlugin, useAbby, useFeatureFlag, useRemoteConfig } =
  createAbby({
    projectId: "<YOUR_PROJECT_ID>",
    currentEnvironment: "development",
    environments: ["development", "production"],
    tests: { footer: { variants: ["dark", "light"] } },
    flags: ["newFeature"],
    remoteConfig: { buttonText: "String" },
  });

// main.ts
createApp(App).use(AbbyPlugin).mount("#app");

// in a component
const { variant, onAct } = useAbby("footer"); // ComputedRef<"dark" | "light">
const newFeature = useFeatureFlag("newFeature"); // ComputedRef<boolean>
const buttonText = useRemoteConfig("buttonText"); // ComputedRef<string>
```

See the [docs](https://docs.tryabby.com/integrations/vue) for SSR / Nuxt usage.
