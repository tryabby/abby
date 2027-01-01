import { ABBY_BASE_URL, type AbbyDataResponse } from "@tryabby/core";
import { rest } from "msw";

const returnData: AbbyDataResponse = {
  tests: [
    {
      name: "test",
      weights: [1, 1, 1, 1],
    },
    {
      name: "test2",
      weights: [1, 0],
    },
  ],
  flags: [
    {
      name: "flag1",
      value: true,
    },
    {
      name: "flag2",
      value: false,
    },
  ],
  remoteConfig: [
    {
      name: "remoteConfig1",
      value: "FooBar",
    },
  ],
};

export const handlers = [
  rest.get(
    `${ABBY_BASE_URL}api/dashboard/:projectId/data`,
    (_req, res, ctx) => {
      return res(ctx.json(returnData));
    }
  ),
  rest.get(`${ABBY_BASE_URL}api/v2/data/:projectId`, (_req, res, ctx) => {
    return res(ctx.json(returnData));
  }),
  rest.post(`${ABBY_BASE_URL}api/event`, (_req, res, ctx) => {
    return res(ctx.status(200), ctx.json({ ok: true }));
  }),
  rest.post(`${ABBY_BASE_URL}api/v2/event`, (_req, res, ctx) => {
    return res(ctx.status(200), ctx.json({ ok: true }));
  }),
];
