# @tryabby/vue

Vue 3 (and Nuxt) integration for [Abby](https://www.tryabby.com): A/B tests, feature flags and remote config.

## Installation

```bash
pnpm i @tryabby/vue
```

## Usage

```ts
// abby.ts
import { createAbby, defineConfig } from "@tryabby/vue";

export const {
  AbbyPlugin,
  useAbby,
  useFeatureFlag,
  useRemoteConfig,
} = createAbby(
  defineConfig({
    projectId: "<YOUR_PROJECT_ID>",
    currentEnvironment: process.env.NODE_ENV,
    environments: ["production", "development"],
    tests: { footer: { variants: ["dark", "orange", "green"] } },
    flags: ["newFeature"],
    remoteConfig: { customButtonText: "String" },
  })
);

// main.ts
createApp(App).use(AbbyPlugin).mount("#app");
```

```vue
<script setup lang="ts">
import { useAbby, useFeatureFlag, useRemoteConfig } from "./abby";

const { variant, onAct } = useAbby("footer");
const newFeature = useFeatureFlag("newFeature");
const buttonText = useRemoteConfig("customButtonText");
</script>

<template>
  <footer :class="variant" @click="onAct">
    <button v-if="newFeature">{{ buttonText }}</button>
  </footer>
</template>
```

All composables return computed refs. See the [docs](https://docs.tryabby.com/integrations/vue) for the full API.
