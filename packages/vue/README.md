# @tryabby/vue

Use Abby experiments, feature flags and remote settings in Vue 3.5+. Each app gets a separate core client, even when the same plugin is reused for server rendering.

## Configure and install

```ts
// abby.ts
import { createAbby } from "@tryabby/vue";

export const abby = createAbby({
  projectId: "your-project",
  environments: ["production"],
  currentEnvironment: "production",
  tests: { headline: { variants: ["short", "long"] } },
  flags: ["showOffer"],
  remoteConfig: { price: "Number" },
});

export const { useAbby, useFeatureFlag, useRemoteConfig, useAbbyClient } = abby;
```

```ts
// main.ts
import { createApp } from "vue";
import App from "./App.vue";
import { abby } from "./abby";

createApp(App).use(abby).mount("#app");
```

```vue
<script setup lang="ts">
import { useAbby, useFeatureFlag, useRemoteConfig } from "./abby";

const { variant, onAct } = useAbby("headline", {
  short: "Start",
  long: "Start a free trial",
});
const offer = useFeatureFlag("showOffer");
const price = useRemoteConfig("price");
</script>

<template>
  <button v-if="variant !== undefined" @click="onAct">
    {{ variant }}
  </button>
  <p v-if="offer">Today's price is {{ price }}</p>
</template>
```

- Omit the lookup to get the configured variant name. The variant is undefined before mount and while waiting for project data. Flags and remote settings use core defaults until data arrives. Use `.value` in script. Templates unwrap computed refs.
- One app shares a request, subscription and experiment exposure across active consumers. A change in an unrelated flag does not send another impression. Call `onAct` from a user action. It refers to the last rendered assignment.
- Pages cached by Vue's `<KeepAlive>` or Nuxt's `<NuxtPage keepalive />` keep receiving variant updates while hidden. They stop tracking on deactivation. Returning to the page starts a new exposure if no other consumer kept the experiment visible.
- `useAbbyClient()` exposes the per-app core instance for user properties and local updates. The core cookie settings apply to experiment persistence. Configure consent before mounting.
- To skip fetching, pass an Abby data response with `app.use(abby, { initialData })`. For server rendering, pass the same data on both sides. No project request or tracking event runs on the server. Render a placeholder for a pending variant.

For Nuxt with Vue 3.5+, install the plugin on the request's Vue app. In Nuxt 4's default layout, put `abby.ts` under `app/` and this plugin under `app/plugins/`.

```ts
// plugins/abby.ts
import { abby } from "~/abby";

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.use(abby);
});
```

## Verify from the workspace root

```sh
pnpm --filter @tryabby/vue... install --frozen-lockfile
pnpm --filter @tryabby/core build
pnpm --filter @tryabby/vue build
pnpm --filter @tryabby/vue test
pnpm --filter @tryabby/vue exec node demo.mjs
```

The test command type-checks valid and deliberately invalid calls, then exercises Vue components, server rendering and hydration. The demo imports the built ESM package and mounts two consumers in jsdom. It records the core event calls locally and fails on unexpected network requests.
