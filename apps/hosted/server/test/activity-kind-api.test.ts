import { expect } from "@effect/vitest";
import { HostedApi } from "@executor-js/hosted-server/contracts";
import { tests } from "@executor-js/lab";
import { Effect, Layer, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import declarations from "./activity-kind-api.verifies.ts";

const published = HostedApi.groups.toolCalls.endpoints.list;
const api = HttpApi.make("activity-kind").add(
  HttpApiGroup.make("toolCalls").add(
    HttpApiEndpoint.get("list", published.path, {
      params: { organization: Schema.String },
      query: published.query as Schema.Codec<unknown, Readonly<Record<string, string>>>,
      success: Schema.Struct({ listed: Schema.Boolean }),
    }),
  ),
);

const served = Effect.gen(function* () {
  const asked: Array<unknown> = [];
  const toolCalls = HttpApiBuilder.group(api, "toolCalls", (handlers) =>
    handlers.handle("list", ({ query }) =>
      Effect.sync(() => {
        asked.push(query);
        return { listed: true };
      }),
    ),
  );
  const { handler, dispose } = HttpRouter.toWebHandler(
    HttpApiBuilder.layer(api).pipe(
      Layer.provide(toolCalls),
      Layer.provide(HttpServer.layerServices),
    ),
    { disableLogger: true },
  );
  yield* Effect.addFinalizer(() => Effect.promise(dispose));
  const list = (query: string) =>
    Effect.promise(() =>
      handler(new Request(`http://localhost/api/organizations/org_lab/tool-calls${query}`)),
    ).pipe(Effect.map((response) => response.status));
  return { asked, list };
});

tests(declarations, {
  "accepts-query-or-mutation": () =>
    Effect.gen(function* () {
      const { asked, list } = yield* served;

      expect(yield* list("?kind=mutation&status=succeeded&range=30d&search=note")).toBe(200);
      expect(asked.at(-1)).toEqual({
        kind: "mutation",
        status: "succeeded",
        range: "30d",
        search: "note",
      });
      expect(yield* list("?kind=query")).toBe(200);
      expect(asked.at(-1)).toEqual({ kind: "query" });
      expect(yield* list("")).toBe(200);
      expect(asked.at(-1)).toEqual({});

      expect(yield* list("?status=other")).toBe(400);
      expect(yield* list("?kind=other")).toBe(400);
      expect(asked.length).toBe(3);
    }),
});
