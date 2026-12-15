import type { MaybeRefOrGetter } from "vue";
import { createAbby } from "../src";
import { mountInProvider } from "./utils";

describe("types", () => {
  it("useAbby returns narrowed variant types", () => {
    const test2Variants = [
      "SimonsText",
      "MatthiasText",
      "TomsText",
      "TimsText",
    ] as const;

    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: {
        test: { variants: ["ONLY_ONE_VARIANT"] },
        test2: { variants: test2Variants },
      },
    });

    const { result: test1 } = mountInProvider(AbbyProvider, () =>
      useAbby("test")
    );
    assertType<"ONLY_ONE_VARIANT" | "">(test1.variant.value);

    const { result: test2 } = mountInProvider(AbbyProvider, () =>
      useAbby("test2")
    );
    assertType<(typeof test2Variants)[number]>(test2.variant.value);
  });

  it("useAbby uses the lookup object for its return type", () => {
    const { AbbyProvider, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["A", "B"] } },
    });

    const { result } = mountInProvider(AbbyProvider, () =>
      useAbby("test", { A: 1, B: 2 } as const)
    );
    assertType<1 | 2>(result.variant.value);
  });

  it("useFeatureFlag and useRemoteConfig return typed values", () => {
    const { AbbyProvider, useFeatureFlag, useRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
      remoteConfig: {
        stringRc: "String",
        numberRc: "Number",
        jsonRc: "JSON",
      },
    });

    const { result } = mountInProvider(AbbyProvider, () => ({
      flag: useFeatureFlag("flag1"),
      stringRc: useRemoteConfig("stringRc"),
      numberRc: useRemoteConfig("numberRc"),
      jsonRc: useRemoteConfig("jsonRc"),
    }));

    expectTypeOf(useFeatureFlag)
      .parameter(0)
      .toEqualTypeOf<MaybeRefOrGetter<"flag1" | "flag2">>();
    expectTypeOf(useRemoteConfig)
      .parameter(0)
      .toEqualTypeOf<MaybeRefOrGetter<"stringRc" | "numberRc" | "jsonRc">>();
    expectTypeOf(result.flag.value).toEqualTypeOf<boolean>();
    expectTypeOf(result.stringRc.value).toEqualTypeOf<string>();
    expectTypeOf(result.numberRc.value).toEqualTypeOf<number>();
    expectTypeOf(result.jsonRc.value).toEqualTypeOf<Record<string, unknown>>();
  });
});
