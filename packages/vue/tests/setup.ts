import fetch from "node-fetch";
import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "./mocks/server";

// @ts-ignore align global fetch with msw v0.49 in jsdom
global.fetch = fetch;

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }));

afterAll(() => server.close());

afterEach(() => {
  server.resetHandlers();
});
