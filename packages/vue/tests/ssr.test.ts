// @vitest-environment node
import { createSSRApp, defineComponent, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createAbby } from "../src";

describe("server side rendering", () => {
  it("renders flags and remote config from initialData and no variant", async () => {
    const { AbbyPlugin, useAbby, useFeatureFlag, useRemoteConfig } = createAbby(
      {
        environments: [""],
        currentEnvironment: "",
        projectId: "123",
        tests: { footer: { variants: ["dark", "light"] } },
        flags: ["newFeature"],
        remoteConfig: { buttonText: "String" },
      }
    );

    const app = createSSRApp(
      defineComponent({
        setup() {
          const { variant } = useAbby("footer");
          const newFeature = useFeatureFlag("newFeature");
          const buttonText = useRemoteConfig("buttonText");
          return () =>
            h("main", [
              h("span", { id: "variant" }, variant.value),
              newFeature.value ? h("p", "new feature") : null,
              h("button", buttonText.value),
            ]);
        },
      })
    );
    app.use(AbbyPlugin, {
      initialData: {
        tests: [{ name: "footer", weights: [1, 1] }],
        flags: [{ name: "newFeature", value: true }],
        remoteConfig: [{ name: "buttonText", value: "Buy now" }],
      },
    });

    const html = await renderToString(app);
    // the variant is only selected on the client to avoid hydration mismatches
    expect(html).toContain('<span id="variant"></span>');
    expect(html).toContain("<p>new feature</p>");
    expect(html).toContain("<button>Buy now</button>");
  });
});
