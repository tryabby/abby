import fetch from "node-fetch";
import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./mocks/server";

// @ts-expect-error node-fetch is not 100% compatible with the DOM types
global.fetch = fetch;

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }));

afterAll(() => server.close());

afterEach(() => {
  server.resetHandlers();

  // the node environment has no document, so there are no cookies to reset
  if (typeof document === "undefined") return;

  // reset the cookies which were written by the Abby core
  // biome-ignore lint/suspicious/noDocumentCookie:>
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0]?.trim();
    if (name) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  }
});
