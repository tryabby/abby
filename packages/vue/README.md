# @tryabby/vue

The official [Vue 3](https://vuejs.org) integration for [Abby](https://tryabby.com).
It has feature parity with the [React integration](../react) and consumes
[`@tryabby/core`](../core) internally, so it works the same way:

- `useAbby` – returns the currently selected variant of an A/B test and `onAct`
- `useFeatureFlag` – returns the value of a feature flag
- `useRemoteConfig` – returns the value of a remote config variable

Everything is fully typed. The names of your tests, flags and remote config
variables are inferred from the config you pass to `createAbby`.

## Installation

```bash
pnpm add @tryabby/vue
```

## Usage

### 1. Create the Abby instance

```ts
// lib/abby.ts
import { createAbby } from "@tryabby/vue";

export const {
  AbbyPlugin,
  AbbyProvider,
  provideAbby,
  useAbby,
  useFeatureFlag,
  useRemoteConfig,
  useFeatureFlags,
  useRemoteConfigVariables,
  getFeatureFlagValue,
  getRemoteConfig,
  getABTestValue,
  getABResetFunction,
  getVariants,
  updateUserProperties,
  withDevtools,
} = createAbby({
  projectId: "YOUR_PROJECT_ID",
  currentEnvironment: "production",
  environments: ["development", "preview", "production"],
  tests: {
    "my-ab-test": {
      variants: ["control", "variant-a", "variant-b"],
    },
  },
  flags: ["my-feature-flag"],
  remoteConfig: {
    "my-string-variable": "String",
  },
});
```

### 2. Install the plugin

```ts
// main.ts
import { createApp } from "vue";
import App from "./App.vue";
import { AbbyPlugin } from "./lib/abby";

createApp(App).use(AbbyPlugin).mount("#app");
```

The plugin fetches the project data on startup. If the data was already
fetched on the server, pass it to the plugin instead:

```ts
app.use(AbbyPlugin, { initialData: fetchedOnTheServer });
```

`provideAbby()` does the same thing but can be called inside any `setup`
function. `<AbbyProvider>` is a component which provides the context to its
subtree only – useful when you want the data to be scoped:

```vue
<script setup lang="ts">
import { AbbyProvider } from "~/lib/abby";
</script>

<template>
  <AbbyProvider :initial-data="serverData">
    <YourApp />
  </AbbyProvider>
</template>
```

Every application, provider and `provideAbby()` call gets its own Abby
instance and its own project data, so one `createAbby()` result can safely be
reused across apps and across concurrent server requests. Keep in mind that the
synchronous helpers (`getFeatureFlagValue`, `getABTestValue`,
`getRemoteConfig`, `getVariants`, `updateUserProperties`, `__abby__`) are tied
to the module level instance and not to a scope, so prefer the composables
inside of components when the scopes differ.

### `createAbby`

#### Parameters

| Name                 | Type     | Required | Description                                                          |
| -------------------- | -------- | :------: | -------------------------------------------------------------------- |
| `projectId`          | `string` |    ✅    | The ID of your project in Abby                                       |
| `currentEnvironment` | `string` |    ✅    | The current environment of your application                          |
| `environments`       | `Array`  |    ✅    | All environments of your application                                 |
| `apiUrl`             | `string` |          | The URL of the Abby API. Defaults to the hosted version              |
| `tests`              | `object` |          | An object containing your defined A/B tests                          |
| `flags`              | `Array`  |          | An array containing the names of your defined feature flags          |
| `remoteConfig`       | `object` |          | An object containing your defined remote config variables            |
| `settings`           | `object` |          | Additional settings (default values, dev overrides, fallbacks, ...)  |
| `user`               | `object` |          | Validators for the user properties used in flag rules                |

#### Return values

| Name                        | Description                                                                   |
| --------------------------- | ----------------------------------------------------------------------------- |
| `AbbyPlugin`                | The Vue plugin (`app.use(AbbyPlugin)`)                                        |
| `AbbyProvider`              | Component which provides the Abby context to its subtree                      |
| `provideAbby`               | Provides the Abby context from inside a `setup` function                      |
| `useAbby`                   | Composable which returns the selected variant and `onAct` of a test           |
| `useFeatureFlag`            | Composable which returns the value of a feature flag                          |
| `useFeatureFlags`           | Composable which returns all flags with their values                          |
| `useRemoteConfig`           | Composable which returns the value of a remote config variable                |
| `useRemoteConfigVariables`  | Composable which returns all remote config variables with their values        |
| `useUpdateUserProperties`   | Composable which returns the user-property updater of the current scope        |
| `getFeatureFlagValue`       | Non-reactive getter for a feature flag                                        |
| `getRemoteConfig`           | Non-reactive getter for a remote config variable                              |
| `getABTestValue`            | Non-reactive getter for the variant of a test                                 |
| `getABResetFunction`        | Returns a function which resets the stored variant of a test                  |
| `getVariants`               | Returns all variants of a test                                                |
| `updateUserProperties`      | Updates the user properties on every live scope (see below)                    |
| `withDevtools`              | Creates a component which mounts the Abby devtools                            |

#### User properties and scopes

`updateUserProperties` of the factory validates the values and applies them to
every live scope, so it fits apps that use a single scope. Inside of a component
prefer `useUpdateUserProperties()`: it targets the instance the component's flags
and remote config are evaluated against, which matters when several apps or
providers use the same `createAbby()` result.

```ts
const updateUserProperties = useUpdateUserProperties();
updateUserProperties({ isBeta: true });
```

### `useAbby`

```vue
<script setup lang="ts">
import { useAbby } from "~/lib/abby";

const { variant, onAct } = useAbby("my-ab-test");
</script>

<template>
  <button @click="onAct">
    {{ variant }}
  </button>
</template>
```

#### Parameters

- `name`: The name of the test. Needs to be one of the configured tests.
- `lookup` (optional): An object which maps every variant to a value. The
  returned `variant` is then the value of the selected variant.

#### Return values

- `variant`: `ComputedRef` with the selected variant. It is an empty string
  until the component is mounted, so that server side rendering and hydration
  don't mismatch.
- `onAct`: A function which should be called when the user performs the action
  which is relevant for the test.

> Vue unwraps refs in templates automatically, so `variant` can be used
> directly in the template. Inside of Javascript you need `variant.value`.

### `useFeatureFlag`

```vue
<script setup lang="ts">
import { useFeatureFlag } from "~/lib/abby";

const showNewFooter = useFeatureFlag("my-feature-flag");
</script>

<template>
  <NewFooter v-if="showNewFooter" />
  <OldFooter v-else />
</template>
```

### `useRemoteConfig`

```vue
<script setup lang="ts">
import { useRemoteConfig } from "~/lib/abby";

const headline = useRemoteConfig("my-string-variable");
</script>

<template>
  <h1>{{ headline }}</h1>
</template>
```

### Nuxt

Create a plugin which installs the Abby plugin. If you want to render the
values on the server as well, fetch the data in your plugin and pass it as
`initialData`:

```ts
// plugins/abby.ts
import { AbbyPlugin } from "~/lib/abby";

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.use(AbbyPlugin, {
    initialData: nuxtApp.payload.data.abby,
  });
});
```

### Devtools

The devtools are framework agnostic, so you can reuse them:

```ts
import DevtoolsFactory from "@tryabby/devtools";
import { withDevtools } from "~/lib/abby";

export const AbbyDevtools = withDevtools(DevtoolsFactory, {
  dangerouslyForceShow: false,
});
```

Then render `<AbbyDevtools />` once in your app. It only shows up in
development mode (or when `dangerouslyForceShow` is set).

## Tests

```bash
pnpm --filter @tryabby/vue test
```
