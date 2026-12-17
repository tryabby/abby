# @tryabby/vue

Use a single factory for the provider and the composables in its descendants.
Each mounted provider owns its own Abby client, including during SSR.

```ts
// abby.ts
import { createAbby } from "@tryabby/vue";

export const { AbbyProvider, useAbby, useFeatureFlag, useRemoteConfig } =
  createAbby({
    projectId: "your-project-id",
    environments: ["production"],
    currentEnvironment: "production",
    tests: { cta: { variants: ["A", "B"] } },
    flags: ["paid"],
    remoteConfig: { limit: "Number" },
  });
```

```vue
<!-- App.vue -->
<script setup lang="ts">
import { AbbyProvider } from "./abby";
import ActionButton from "./ActionButton.vue";
</script>

<template>
  <AbbyProvider><ActionButton /></AbbyProvider>
</template>
```

```vue
<!-- ActionButton.vue -->
<script setup lang="ts">
import { useAbby, useFeatureFlag, useRemoteConfig } from "./abby";

const { variant, onAct } = useAbby("cta", { A: "Start", B: "Commencer" });
const paid = useFeatureFlag("paid");
const limit = useRemoteConfig("limit");
</script>

<template>
  <button v-if="variant" @click="onAct">{{ variant }}</button>
  <span v-if="paid">Limit {{ limit }}</span>
</template>
```

Pass an optional `AbbyDataResponse` as `:initial-data="snapshot"` on
`AbbyProvider` to seed flags and config on both server and client. Without
it the provider loads project data on mount. The snapshot is read once.
Use `useAbbyClient().loadProjectData()` to refresh from a descendant.

The variant stays undefined through SSR and the first hydration render.
Each mounted `useAbby` tracks the selected variant when it becomes available
or changes. Calling `onAct` records the original variant key, even when
displaying a translated label. Omit the lookup to get the key directly.

Run `pnpm --filter @tryabby/vue test` after building core. The test command
checks the compile-time examples in `tests/types.ts` and runs the Vue tests.
