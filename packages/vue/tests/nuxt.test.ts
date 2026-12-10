import abbyVueModule from "../src/nuxt";

describe("Nuxt module", () => {
  it("is a Nuxt module named @tryabby/vue", async () => {
    expect(typeof abbyVueModule).toBe("function");
    const meta = await (abbyVueModule as any).getMeta();
    expect(meta?.name).toBe("@tryabby/vue");
    expect(meta?.configKey).toBe("abby");
  });
});
