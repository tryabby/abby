import { parseCookies } from "../src/helpers";

describe("parseCookies", () => {
  it("skips cookies that fail to decode and keeps valid ones", () => {
    const cookies = parseCookies("ok=hello; broken=100%; also=world");
    expect(cookies.ok).toBe("hello");
    expect(cookies.also).toBe("world");
    expect(cookies.broken).toBeUndefined();
  });

  it("parses ordinary cookies", () => {
    const cookies = parseCookies("foo=bar; baz=qux");
    expect(cookies).toEqual({ foo: "bar", baz: "qux" });
  });
});
