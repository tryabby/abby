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
    currentEnvironment: "production",
    environments: ["development", "production"],
    tests: {
      hero: { variants: ["control", "variant"] },
    },
    flags: ["newFeature"],
    remoteConfig: { title: "String" },
  },
});
```

`currentEnvironment` and `environments` are required. Remote config types
are `"String"`, `"Number"` or `"JSON"`. `apiUrl` is optional and defaults to
Abby's API; if you set it, it must end with a trailing slash
(e.g. `"https://www.tryabby.com/"`), because core appends `api/v2/...`
directly to it.

```ts
// main.ts
import { createApp } from "vue";
import App from "./App.vue";
import { abby } from "./abby";

createApp(App).use(abby).mount("#app");
```

Installing the plugin loads the project data and subscribes to core
updates, so the composables below stay current (including after
`abby.updateUserProperties(...)`). No provider component is needed.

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

For SSR, pass the data your server fetched as `initialData` (the API's
array-shaped response) and the plugin will hydrate from it instead of
fetching on install:

```ts
export const abby = createAbby({
  abbyConfig: { /* as above */ },
  initialData: {
    tests: [{ name: "hero", weights: [50, 50] }],
    flags: [{ name: "newFeature", value: true }],
    remoteConfig: [{ name: "title", value: "Hello" }],
  },
});
```

## SSR

All cookie access is guarded by `typeof window === "undefined"`, and variants
start as `""` until data is available, so the package is safe to use during
server-side rendering.

`initialData` only carries test weights, not the variant the server
selected, so pass that selection to the client explicitly or hydration may
render a different variant than the server did. Serialize
`abby.getInitialVariants()` with the page on the server and hand it back as
`initialVariants` on the client:

```ts
// server
const abby = createAbby({ abbyConfig, initialData });
const initialVariants = abby.getInitialVariants(); // e.g. { hero: "a" }

// client
const abby = createAbby({ abbyConfig, initialData, initialVariants });
```

A variant already persisted in the browser from an earlier visit is never
overwritten by `initialVariants`; without `initialData` or
`initialVariants` it also stays hidden (variant `""`) until project data
has loaded, so hydration matches the server's empty state. Stored cookie consent is applied before
adoption: if the visitor has opted out (or `cookies.disableByDefault` is
set), the server-selected variant is kept in memory for that page load only
and no assignment cookie is written.
