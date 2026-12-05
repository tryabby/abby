import { createAbby } from "../src";
import { withSetup } from "./utils";

const test2Variants = [
  "SimonsText",
  "MatthiasText",
  "TomsText",
  "TimsText",
] as const;

const {
  AbbyPlugin,
  useAbby,
  useFeatureFlag,
  useFeatureFlags,
  useRemoteConfig,
  getABTestValue,
  getRemoteConfig,
  getFeatureFlagValue,
} = createAbby({
  environments: [""],
  currentEnvironment: "",
  projectId: "123",
  tests: {
    test: { variants: ["ONLY_ONE_VARIANT"] },
    test2: { variants: test2Variants },
  },
  flags: ["flag1", "flag2"],
  remoteConfig: {
    stringConfig: "String",
    numberConfig: "Number",
    jsonConfig: "JSON",
  },
});

describe("useAbby types", () => {
  it("narrows the variant", () => {
    withSetup(() => {
      expectTypeOf(useAbby("test").variant.value).toEqualTypeOf<
        "ONLY_ONE_VARIANT" | ""
      >();
      expectTypeOf(useAbby("test2").variant.value).toEqualTypeOf<
        (typeof test2Variants)[number] | ""
      >();
      expectTypeOf(useAbby("test2").onAct).toEqualTypeOf<() => void>();
    }, AbbyPlugin);
  });

  it("maps the lookup object", () => {
    withSetup(() => {
      const { variant } = useAbby("test2", {
        SimonsText: 1,
        MatthiasText: 2,
        TomsText: 3,
        TimsText: 4,
      });
      expectTypeOf(variant.value).toEqualTypeOf<1 | 2 | 3 | 4 | undefined>();
      expectTypeOf(
        getABTestValue("test", { ONLY_ONE_VARIANT: "x" })
      ).toEqualTypeOf<"x">();
    }, AbbyPlugin);
  });

  it("rejects unknown tests and incomplete lookups", () => {
    withSetup(() => {
      // @ts-expect-error unknown test
      useAbby("unknownTest");
      // @ts-expect-error missing variants in lookup
      useAbby("test2", { SimonsText: 1 });
    }, AbbyPlugin);
  });
});

describe("feature flag types", () => {
  it("returns booleans", () => {
    withSetup(() => {
      expectTypeOf(useFeatureFlag("flag1").value).toEqualTypeOf<boolean>();
      expectTypeOf(getFeatureFlagValue("flag2")).toEqualTypeOf<boolean>();
      expectTypeOf(useFeatureFlags().value[0].name).toEqualTypeOf<
        "flag1" | "flag2"
      >();
      // @ts-expect-error unknown flag
      useFeatureFlag("unknownFlag");
    }, AbbyPlugin);
  });
});

describe("remote config types", () => {
  it("maps the config type to the value type", () => {
    withSetup(() => {
      expectTypeOf(
        useRemoteConfig("stringConfig").value
      ).toEqualTypeOf<string>();
      expectTypeOf(
        useRemoteConfig("numberConfig").value
      ).toEqualTypeOf<number>();
      expectTypeOf(getRemoteConfig("numberConfig")).toEqualTypeOf<number>();
      expectTypeOf(useRemoteConfig("jsonConfig").value).toEqualTypeOf<
        Record<string, unknown>
      >();
      // @ts-expect-error unknown remote config
      useRemoteConfig("unknownConfig");
    }, AbbyPlugin);
  });
});
