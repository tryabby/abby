# @tryabby/vue

Use Abby experiments, feature flags and remote configuration in Vue 3. Each
call to `createAbby` owns a core client and an in-memory experiment assignment
store. Create one client per app, or one per request for server rendering.

## Setup

```ts
// abby.ts
import { createAbby } from "@tryabby/vue";

export const { abby, useAbby, useFeatureFlag, useRemoteConfig } = createAbby({
  projectId: "your-project",
  currentEnvironment: "production",
  environments: ["production"],
  flags: ["express"],
  remoteConfig: { days: "Number" },
  tests: { copy: { variants: ["A", "B"] } },
});
```

Load the project before mounting the app so the first assignment uses the
server's weights. Call `await abby.loadProjectData()` in the application
entry point or call `abby.init(data)` with an existing core response.

```vue
<script setup lang="ts">
import { useAbby, useFeatureFlag, useRemoteConfig } from "./abby";

const express = useFeatureFlag("express");
const days = useRemoteConfig("days");
const { variant, onAct } = useAbby("copy", { A: "Try it", B: "Buy now" });
</script>

<template>
  <p v-if="express">Express delivery in {{ days }} days</p>
  <button type="button" @click="onAct">{{ variant }}</button>
</template>
```

The composables return read-only computed refs. Use `.value` in script.
Without a mapping, `variant` contains the raw experiment value. A mapping
changes the displayed value only. The core HTTP service receives the raw
variant on exposure (`PING`) and when `onAct()` runs (`ACT`). Its usual
localhost and server-side event suppression applies.

Call composables inside component setup or an active effect scope.
Subscriptions end with the scope. The assignment survives remounting
within one client and resets with a new client. No cookies are written
by this adapter. For SSR, render experiment-dependent content on the
client when assignments would otherwise differ across hydration.

## Verification

From the workspace root, run `pnpm --filter @tryabby/vue... build`, then
`pnpm --filter @tryabby/vue test` for the type checks and Vitest suite.
