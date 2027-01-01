import fetch from "node-fetch";
import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./mocks/server";

// @ts-ignore polyfill fetch for msw in jsdom
global.fetch = fetch;

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }));

afterAll(() => server.close());

afterEach(() => {
  server.resetHandlers();
});
