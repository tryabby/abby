import { createSSRApp, defineComponent, h } from "vue";
// @vitest-environment node
import { renderToString } from "vue/server-renderer";
import { createAbby } from "../src";

describe("SSR", () => {
  it("doesn't render a variant on the server", async () => {
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { showFooter: { variants: ["current", "new"] } },
    });

    const Component = defineComponent({
      setup() {
        const { variant: typedVariant } = useAbby("showFooter");
        // widen the type, the server renders an empty string
        const variant = typedVariant as { value: string };
        return () => [
          variant.value === "" ? h("span", "SSR!") : null,
          variant.value === "current" ? h("span", "Secret") : null,
          variant.value === "new" ? h("span", "Very Secret") : null,
        ];
      },
    });

    const app = createSSRApp(Component);
    app.use(AbbyPlugin, {
      initialData: {
        flags: [],
        tests: [{ name: "showFooter", weights: [0.5, 0.5] }],
        remoteConfig: [],
      },
    });
    const html = await renderToString(app);

    expect(html).toContain("SSR!");
    expect(html).not.toContain("Secret");
  });

  it("renders the correct feature flag and remote config on the server", async () => {
    const { AbbyProvider, useFeatureFlag, useRemoteConfig } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      flags: ["flag1", "flag2"],
      remoteConfig: { remoteConfig1: "String" },
    });

    const Child = defineComponent({
      setup() {
        const flag1 = useFeatureFlag("flag1");
        const flag2 = useFeatureFlag("flag2");
        const rc = useRemoteConfig("remoteConfig1");
        return () =>
          h("div", [
            flag1.value ? h("span", "flag1-on") : null,
            flag2.value ? h("span", "flag2-on") : null,
            h("span", `rc:${rc.value}`),
          ]);
      },
    });

    const app = createSSRApp({
      render: () =>
        h(
          AbbyProvider,
          {
            initialData: {
              flags: [
                { name: "flag1", value: true },
                { name: "flag2", value: false },
              ],
              tests: [],
              remoteConfig: [{ name: "remoteConfig1", value: "ServerValue" }],
            },
          },
          { default: () => h(Child) }
        ),
    });
    const html = await renderToString(app);

    expect(html).toContain("flag1-on");
    expect(html).not.toContain("flag2-on");
    expect(html).toContain("rc:ServerValue");
  });
});
