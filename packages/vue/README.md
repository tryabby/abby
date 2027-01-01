# `@tryabby/vue`

Official Vue 3 & Nuxt 3 integration for [Abby](https://tryabby.com) — type-safe A/B testing, feature flags, and remote config powered by `@tryabby/core`.

## Installation

```bash
pnpm add @tryabby/vue
```

## Setup

Create a typed Abby instance using `createAbby`:

```ts
// abby.ts
import { createAbby } from "@tryabby/vue";

export const {
  AbbyProvider,
  abbyPlugin,
  fetchAbbyData,
  useAbby,
  useFeatureFlag,
  useFeatureFlags,
  useRemoteConfig,
  useRemoteConfigVariables,
  getFeatureFlagValue,
  getRemoteConfig,
  getABTestValue,
  getVariants,
  getABResetFunction,
  withDevtools,
} = createAbby({
  projectId: "YOUR_PROJECT_ID",
  currentEnvironment: "production",
  environments: ["development", "production"],
  tests: {
    footerTest: {
      variants: ["OldFooter", "NewFooter"],
    },
  },
  flags: ["darkMode", "betaCheckout"],
  remoteConfig: {
    welcomeHeadline: "String",
    maxItems: "Number",
  },
});
```

### Option A: Wrap with `<AbbyProvider>`

```vue
<!-- App.vue -->
<script setup lang="ts">
import { AbbyProvider } from "./abby";
</script>

<template>
  <AbbyProvider>
    <RouterView />
  </AbbyProvider>
</template>
```

### Option B: Install globally via `app.use(abbyPlugin)` (Vue 3 / Nuxt 3)

```ts
// main.ts
import { createApp } from "vue";
import App from "./App.vue";
import { abbyPlugin } from "./abby";

const app = createApp(App);
app.use(abbyPlugin);
app.mount("#app");
```

For Nuxt 3 SSR, prefetch project data on the server with `fetchAbbyData()` and pass `initialData` + request `cookies` to `<AbbyProvider>` or `abbyPlugin`.

## Usage in Components

```vue
<script setup lang="ts">
import { useAbby, useFeatureFlag, useRemoteConfig } from "./abby";

const { variant, onAct } = useAbby("footerTest");
const isDarkMode = useFeatureFlag("darkMode");
const headline = useRemoteConfig("welcomeHeadline");
</script>

<template>
  <section :class="{ dark: isDarkMode }">
    <h1>{{ headline }}</h1>
    <button v-if="variant === 'NewFooter'" @click="onAct">
      Try New Footer
    </button>
  </section>
</template>
```
