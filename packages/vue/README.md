# @tryabby/vue

Abby A/B testing, feature flags and remote config for Vue 3 (and Nuxt).

## Installation

```bash
npm install @tryabby/vue
# or
yarn add @tryabby/vue
# or
pnpm add @tryabby/vue
```

## Usage

### Setup

Create an Abby instance and install the plugin (or use `<AbbyProvider>`):

```vue
<!-- main.ts -->
<script lang="ts">
import { createApp } from "vue";
import { createAbby } from "@tryabby/vue";
import App from "./App.vue";

export const { AbbyPlugin } = createAbby({
  projectId: "123",
  currentEnvironment: "production",
  environments: ["production", "development"],
  tests: { "my-test": { variants: ["A", "B"] } },
  flags: ["newFeature"],
  remoteConfig: { welcomeMessage: "String" },
});

createApp(App).use(AbbyPlugin).mount("#app");
</script>
```

Alternatively, wrap your app in `<AbbyProvider>`:

```vue
<script setup lang="ts">
import { createAbby } from "@tryabby/vue";

const { AbbyProvider } = createAbby({
  projectId: "123",
  currentEnvironment: "production",
  environments: ["production", "development"],
  tests: { "my-test": { variants: ["A", "B"] } },
  flags: ["newFeature"],
});
</script>

<template>
  <AbbyProvider>
    <App />
  </AbbyProvider>
</template>
```

If you fetched the project data on the server (e.g. in a Nuxt server plugin),
pass it as `initialData` to `<AbbyProvider>` (or as the plugin option) to skip
the client-side request:

```vue
<AbbyProvider :initial-data="initialData">
  <App />
</AbbyProvider>
```

### A/B Testing

```vue
<script setup lang="ts">
import { createAbby } from "@tryabby/vue";

const { useAbby } = createAbby({
  projectId: "123",
  currentEnvironment: "production",
  environments: ["production", "development"],
  tests: {
    "my-test": { variants: ["A", "B"] },
  },
});

const { variant, onAct } = useAbby("my-test");
</script>

<template>
  <div v-if="variant === 'A'">Variant A</div>
  <div v-else-if="variant === 'B'">Variant B</div>
  <button @click="onAct">Convert</button>
</template>
```

`variant` is a `Ref` that starts out as `""` on the first render (including
SSR) and resolves to the selected variant on the client, so there is no
hydration mismatch. You can also pass a lookup object to map variants to
values:

```ts
const { variant } = useAbby("my-test", { A: "Hello", B: "Bonjour" });
// variant.value is "Hello" | "Bonjour"
```

### Feature Flags

```vue
<script setup lang="ts">
const isEnabled = useFeatureFlag("newFeature");
</script>

<template>
  <div v-if="isEnabled">New feature is enabled</div>
</template>
```

### Remote Config

```vue
<script setup lang="ts">
const welcomeMessage = useRemoteConfig("welcomeMessage");
</script>

<template>
  <h1>{{ welcomeMessage }}</h1>
</template>
```

### Helpers

```ts
// Get a feature flag value outside a component
getFeatureFlagValue("newFeature");

// Get a remote config value outside a component
getRemoteConfig("welcomeMessage");

// Get an A/B test variant outside a component
getABTestValue("my-test");

// Get all variants of a test
getVariants("my-test");

// Reset an A/B test (clears the stored variant)
const reset = getABResetFunction("my-test");
reset();

// List all flags / remote config variables (reactive)
const flags = useFeatureFlags();
const variables = useRemoteConfigVariables();

// Update user properties (e.g. for targeting)
updateUserProperties({ plan: "pro" });

// The underlying core instance
__abby__;
```

## Nuxt

Install the module in `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ["@tryabby/vue/nuxt"],
  abby: {
    projectId: "123",
    currentEnvironment: process.env.NODE_ENV,
    environments: ["production", "development"],
    tests: { "my-test": { variants: ["A", "B"] } },
    flags: ["newFeature"],
  },
});
```

The module installs `AbbyPlugin` for you and exposes the core instance as
`$abby`. Then use the composables (`useAbby`, `useFeatureFlag`,
`useRemoteConfig`) in any component — import them from `createAbby` as above,
or use the `$abby` instance directly.

## License

ISC
