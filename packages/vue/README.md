# @tryabby/vue

Vue 3 integration for [Abby](https://tryabby.com).

## Installation

```bash
npm install @tryabby/vue
```

## Usage

```ts
// abby.ts
import { createAbby } from "@tryabby/vue";

export const abby = createAbby({
  abbyConfig: {
    projectId: "YOUR_PROJECT_ID",
    apiUrl: "https://api.tryabby.com",
    tests: {
      hero: { variants: ["control", "variant"] },
    },
    flags: ["newFeature"],
    remoteConfig: { title: "string" },
  },
});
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
import { abby } from "./abby";

const { variant, onAct } = abby.useAbby("hero");
const newFeature = abby.useFeatureFlag("newFeature");
const title = abby.useRemoteConfig("title");
</script>

<template>
  <h1 v-if="newFeature">{{ title }}</h1>
  <button @click="onAct">Click me ({{ variant }})</button>
</template>
```

`useAbby` returns `{ variant, onAct }` where `variant` is a `ComputedRef<string>`
(empty string until project data is loaded, so SSR output is stable) and `onAct`
reports an `ACT` event. `useFeatureFlag` and `useRemoteConfig` return
`ComputedRef`s that update automatically when project data changes.

## SSR

All cookie access is guarded by `typeof window === "undefined"`, and variants
start as `""` until data is available, so the package is safe to use during
server-side rendering.
