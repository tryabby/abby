import { createAbby } from "../src";
import { TestStorageService } from "../src/StorageService";
import { withSetup } from "./utils";

describe("createAbby helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("getInitialData uses config.fetch and the CDN URL when configured", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ tests: [], flags: [], remoteConfig: [] }),
    });

    const { getInitialData } = createAbby({
      environments: ["production"],
      currentEnvironment: "production",
      projectId: "proj-1",
      apiUrl: "https://api.example/",
      fetch: fetchImpl,
      __experimentalCdnUrl: "https://cdn.example",
    });

    await getInitialData();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://cdn.example/proj-1/production"
    );
  });

  it("forwards expiresInDays, including an explicit zero, to TestStorageService", () => {
    const getSpy = vi.spyOn(TestStorageService, "get").mockReturnValue(null);
    const setSpy = vi.spyOn(TestStorageService, "set");
    const { AbbyPlugin, useAbby } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
      tests: { test: { variants: ["A", "B"] } },
      cookies: { expiresInDays: 0 },
    });

    withSetup(() => useAbby("test"), AbbyPlugin);

    expect(getSpy).toHaveBeenCalled();
    expect(setSpy).toHaveBeenCalled();
    const last = setSpy.mock.calls.at(-1);
    expect(last?.[3]).toEqual({ expiresInDays: 0 });
  });
});
