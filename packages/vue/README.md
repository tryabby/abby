# `@tryabby/vue`

Vue 3 and Nuxt integration for [Abby](https://tryabby.com) built on top of `@tryabby/core`.

## Installation

```bash
pnpm add @tryabby/vue
```

## Quick Start (Vue 3)

Create your typed Abby instance once (e.g. `src/abby.ts`):

```ts
import { createAbby, defineConfig } from "@tryabby/vue";

const abbyConfig = defineConfig(
  {
    projectId: "your-project-id",
    currentEnvironment: "production",
  },
  {
    environments: ["development", "production"],
    tests: {
      ctaColor: { variants: ["blue", "green"] },
    },
    flags: ["newNavbar"],
    remoteConfig: {
      heroTitle: "String",
      maxItems: "Number",
    },
  }
);

export const {
  AbbyPlugin,
  AbbyProvider,
  useAbby,
  useFeatureFlag,
  useFeatureFlags,
  useRemoteConfig,
  useRemoteConfigVariables,
  getFeatureFlagValue,
  getRemoteConfig,
  getABTestValue,
  getABResetFunction,
  getVariants,
  updateUserProperties,
  withDevtools,
} = createAbby(abbyConfig);
```

Install the plugin in `src/main.ts` (or wrap your tree in `<AbbyProvider>`):

```ts
import { createApp } from "vue";
import App from "./App.vue";
import { AbbyPlugin } from "./abby";

createApp(App).use(AbbyPlugin).mount("#app");
```

Use composables inside any component:

```vue
<script setup lang="ts">
import { useAbby, useFeatureFlag, useRemoteConfig } from "./abby";

const { variant, onAct } = useAbby("ctaColor");
const showNewNavbar = useFeatureFlag("newNavbar");
const heroTitle = useRemoteConfig("heroTitle");
</script>

<template>
  <header v-if="showNewNavbar">{{ heroTitle }}</header>
  <button @click="onAct">Variant: {{ variant }}</button>
</template>
```

## Nuxt 3 Usage

Register `AbbyPlugin` inside `plugins/abby.ts`:

```ts
import { AbbyPlugin } from "~/abby";

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.use(AbbyPlugin);
});
```

> **SSR note:** A module-level `createAbby(...)` instance exported from `~/abby` is shared across server requests in Node/Nitro. This works for anonymous/static evaluations, but if your app uses per-request user targeting with `updateUserProperties(...)`, create a fresh `createAbby(...)` instance per request inside `defineNuxtPlugin` so user state is not shared across requests.
