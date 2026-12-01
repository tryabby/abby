# Abby for Vue 3

Install `@tryabby/vue` in a Vue 3.5 application. Create the plugin from your project configuration and install it before mounting the app.

```ts
import { createApp } from "vue";
import { createAbby } from "@tryabby/vue";
import App from "./App.vue";

export const abby = createAbby({
  projectId: "YOUR_PROJECT_ID", currentEnvironment: "production",
  environments: ["production"], flags: ["newCheckout"],
  remoteConfig: { checkoutLabel: "String" },
  tests: { checkout: { variants: ["control", "short"] } },
});
createApp(App).use(abby).mount("#app");
```

Inside a component's setup, the three composables return computed values that update when the core loads project data.

```vue
<script setup lang="ts">
import { abby } from "./abby";
const enabled = abby.useFeatureFlag("newCheckout");
const label = abby.useRemoteConfig("checkoutLabel");
const { variant, onAct } = abby.useAbby("checkout", {
  control: "Checkout", short: "Pay",
});
</script>
<template>
  <button v-if="enabled" @click="onAct">{{ label || variant }}</button>
</template>
```

Each installation gets its own core instance. For SSR or a preloaded application, pass the same project response into `app.use(abby, initialData)` on the server and client. The A/B test renders its first configured variant for hydration, then selects the visitor's assigned variant on mount. Call `onAct()` on conversion to record the raw variant name even when the display value uses a lookup.
