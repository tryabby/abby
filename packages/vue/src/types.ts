import type { Component } from "vue";

/**
 * Resolves the value which is returned by `useAbby`.
 * If a lookup object is given, the value of the currently selected key is
 * returned, otherwise the plain variant is returned.
 */
export type ABTestReturnValue<Lookup, TestVariant> = Lookup extends undefined
  ? TestVariant
  : TestVariant extends keyof Lookup
    ? Lookup[TestVariant]
    : never;

/**
 * Structural type of a devtools factory (as exported by `@tryabby/devtools`).
 * We only rely on the shape so that this package does not need to depend on
 * the devtools package or on its Svelte runtime.
 */
export type DevtoolsFactory = {
  create: (props: any) => () => void;
};

export type AbbyDevtoolProps = {
  abby: unknown;
  dangerouslyForceShow?: boolean;
};

/**
 * This function can be used to create a Vue component which mounts the
 * devtools when the app runs in development mode.
 */
export type withDevtoolsFunction = (
  factory: DevtoolsFactory,
  props?: Omit<AbbyDevtoolProps, "abby"> & {
    dangerouslyForceShow?: boolean;
  }
) => Component;
