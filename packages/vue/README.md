# @tryabby/vue

## createAbby

### Parameters

The `createAbby` function takes an object as a parameter. The object can contain the following properties:

| Name               | Type     | Required | Description                                             | details               |
| ------------------ | -------- | :------: | ------------------------------------------------------- | --------------------- |
| projectId          | `string` |    ✅    | The ID of your project in Abby                          | -                     |
| apiUrl             | `string` |          | The URL of the Abby API. Defaults to the hosted version | -                     |
| currentEnvironment | `string` |    ✅    | The current environment of your application             | [link](/environments) |
| tests              | `object` |          | An object containing your defined A/B Tests             | -                     |
| flags              | `array`  |          | An array containing your defined Feature Flags          | -                     |
| remoteConfig       | `object` |          | An object containing your defined Remote Config variables | -                   |
| settings           | `object` |          | An object with additional settings for Abby             | -                     |

#### tests

The tests property is an object containing your defined A/B Tests. You probably want to use the Copy Button in your dashboard to copy the tests object.
The keys of the object represent the names of your predefined A/B tests. The values are objects containing the following properties:

| Name     | Type            | Required | Description                                             |
| -------- | --------------- | :------: | ------------------------------------------------------- |
| variants | `Array<string>` |    ✅    | An array of strings containing the variants of the test |

##### Example

```ts
const abby = createAbby({
  // ... your config
  tests: {
    "test-abtest": {
      variants: ["control", "variant-a", "variant-b"],
    },
  },
});
```

#### flags

The flags property is an array containing your defined Feature Flags. You probably want to use the Copy Button in your dashboard to copy the flags array.

##### Example

```ts
const abby = createAbby({
  // ... your config
  flags: ["test-flag"],
});
```

#### remoteConfig

The remoteConfig property is an object containing your defined Remote Config variables. The keys are the names of the variables, the values are their types (`"String"`, `"Number"` or `"JSON"`).

##### Example

```ts
const abby = createAbby({
  // ... your config
  remoteConfig: {
    "support-email": "String",
  },
});
```

#### settings

The settings property is an object containing additional settings for Abby. The following properties are available:

- `flags.defaultValue`: The default value that is used for all flags.
- `flags.devOverrides`: An object containing the values of feature flags in development mode. The keys of the object represent the names of the flags.
- `remoteConfig.defaultValues`: An object with the default values for each remote config type.
- `remoteConfig.devOverrides`: An object containing the values of remote config variables in development mode.

### Return Values

#### useAbby

`useAbby` is a Vue composable to access the value of an A/B Test.
Recurring users will always get the same value for a test.
New users will get a random value for a test depending on the defined weights.

##### Parameters

- `name`: The name of the test, needs to be one of the defined tests.
- `lookupObject (optional)`: An object that maps the variants to custom values.

##### Return Values

- `variant`: The variant of the test as a reactive `ComputedRef`. On the server it is always an empty string to avoid SSR mismatches.

- `onAct`: A function to call when the user performs an action associated with the test. _Type: `() => void`_

#### useFeatureFlag

`useFeatureFlag` is a Vue composable to access the value of a Feature Flag.

##### Parameters

The name of the flag, needs to be one of the defined flags.

##### Return Value

The value of the flag as a reactive `ComputedRef`. _Type: `ComputedRef<boolean>`_

#### useRemoteConfig

`useRemoteConfig` is a Vue composable to access the value of a Remote Config variable.

##### Parameters

The name of the remote config variable, needs to be one of the defined variables.

##### Return Value

The value of the remote config variable as a reactive `ComputedRef` with the type of the variable.

#### AbbyProvider

A Vue component to wrap your application.

##### Props

- `initialData (optional)`: The data (weights, tests, etc). If not provided, the data will be fetched on the client.

##### Example

```vue
<script setup lang="ts">
import { AbbyProvider } from "./abby";
</script>

<template>
  <AbbyProvider>
    <slot />
  </AbbyProvider>
</template>
```

#### getFeatureFlagValue

`getFeatureFlagValue` is a function to access the value of a feature flag. This can be called in a non-reactive scope.

##### Parameters

The name of the flag, needs to be one of the defined flags.

#### getRemoteConfig

`getRemoteConfig` is a function to access the value of a remote config variable. This can be called in a non-reactive scope.

##### Parameters

The name of the remote config variable, needs to be one of the defined variables.

#### getABTestValue

`getABTestValue` is a function to access the user's variant of an A/B Test. This can be called in a non-reactive scope.
If the user is new, a random variant will be generated based on the weights, persisted in a cookie and returned.
Otherwise the variant will be read from the cookie and returned.

##### Parameters

The name of the test, needs to be one of the defined tests.
Optionally a lookup object that maps the variants to custom values.

##### Return Values

The variant of the test.

#### getABResetFunction

This is a function which returns a function that can be used to reset the stored variant for the current user.
This means the cookie will be deleted and the user will get a new variant on the next page load.

#### getVariants

This is a function to get a list of all variants for a given test.

#### useFeatureFlags

`useFeatureFlags` is a Vue composable that returns an array of all feature flags with their name and value.

#### useRemoteConfigVariables

`useRemoteConfigVariables` is a Vue composable that returns an array of all remote config variables with their name and value.

#### updateUserProperties

`updateUserProperties` is a function to set user properties that are used to evaluate rule sets for feature flags and remote config variables.
