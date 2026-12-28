import { expectTypeOf } from "vitest";
import { createAbby, defineConfig } from "../src";

// Compiled by tsc. Never run these setup-only functions outside Vue.
export function checkTypes() {
  const config = defineConfig(
    { projectId: "docs", currentEnvironment: "production" },
    {
      environments: ["production"],
      flags: ["search", "newUI"],
      remoteConfig: { title: "String", size: "Number", theme: "JSON" },
      tests: {
        cta: { variants: ["trial", "buy"] },
        logo: { variants: ["small"] },
      },
    }
  );
  const abby = createAbby(config);
  const cta = abby.useAbby("cta");
  expectTypeOf(cta.variant.value).toEqualTypeOf<"trial" | "buy" | undefined>();
  expectTypeOf(cta.onAct).toEqualTypeOf<() => void>();
  const mapped = abby.useAbby("cta", { trial: 7, buy: 0 });
  expectTypeOf(mapped.variant.value).toEqualTypeOf<7 | 0 | undefined>();
  expectTypeOf(abby.useFeatureFlag("search").value).toEqualTypeOf<boolean>();
  expectTypeOf(abby.useRemoteConfig("title").value).toEqualTypeOf<string>();
  expectTypeOf(abby.useRemoteConfig("size").value).toEqualTypeOf<number>();
  expectTypeOf(abby.useRemoteConfig("theme").value).toEqualTypeOf<
    Record<string, unknown>
  >();
  // @ts-expect-error Unknown flag.
  abby.useFeatureFlag("size");
  // @ts-expect-error Unknown setting.
  abby.useRemoteConfig("search");
  // @ts-expect-error Unknown test.
  abby.useAbby("missing");
  // @ts-expect-error All configured variants must have a mapping.
  abby.useAbby("cta", { trial: 1 });
  // @ts-expect-error Override type follows the remote setting.
  abby.useAbbyClient().updateRemoteConfig("size", "42");
  // @ts-expect-error Variant belongs to another test.
  abby.useAbbyClient().updateLocalVariant("cta", "small");
  // @ts-expect-error Composables expose read-only computed values.
  cta.variant.value = "trial";
}
