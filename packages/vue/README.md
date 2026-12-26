# `@tryabby/vue`

Vue 3 integration for [Abby](https://tryabby.com) providing type-safe A/B testing, feature flags, and remote configuration.

## Usage

```ts
import { createAbby } from "@tryabby/vue";

export const {
  AbbyProvider,
  AbbyPlugin,
  useAbby,
  useFeatureFlag,
  useRemoteConfig,
} = createAbby({
  projectId: "your-project-id",
  currentEnvironment: "production",
  environments: ["production", "development"],
  tests: {
    footer: { variants: ["old", "new"] },
  },
  flags: ["darkMode"],
  remoteConfig: {
    welcomeText: "String",
  },
});
```

Wrap your app with `<AbbyProvider>` or install via `app.use(AbbyPlugin)`, then call `useAbby`, `useFeatureFlag`, or `useRemoteConfig` inside `<script setup>`.
