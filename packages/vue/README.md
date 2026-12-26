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

## SSR & Nuxt

- Pass per-request `initialData` (and optional `user` properties for rule evaluation) to `<AbbyProvider :initial-data="data" :user="user">` or `app.use(AbbyPlugin, { initialData: data, user })`.
- On the client, updating the `:user` prop on `<AbbyProvider>` reactively merges the new properties via `updateUserProperties` (values must satisfy the configured `user` schema).
- When `initialData` is omitted during SSR, only isolated configured defaults (`devOverrides`, `fallbackValues`, `defaultValue`) are rendered without reading or mutating the shared core instance.
- Direct helpers (`getFeatureFlagValue`, `getRemoteConfig`, `getABTestValue`) are **client-only** and read from the shared client instance; during SSR, always use the composables (`useFeatureFlag`, `useRemoteConfig`, `useAbby`) so each request reads its isolated snapshot.
