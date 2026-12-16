import { expect } from "@effect/vitest";
import { localHost, tests } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./tool-call-kind.verifies.ts";

const shelf = `import { defineApp, mutation, object, query, router } from "apps";
import { always } from "apps/operations/approval";

const look = query({ description: "Look at the shelf", input: object({}) }, async () => ({ books: 2 }));
const add = mutation({ description: "Add a book", input: object({}) }, async () => ({ books: 3 }));
const drop = mutation({ description: "Drop a book", input: object({}) }, async () => {
  throw new Error("The shelf is nailed shut.");
});
const burn = mutation(
  { description: "Burn the shelf", input: object({}), approval: always() },
  async () => ({ books: 0 }),
);

export default defineApp({}, { tools: router({ look, add, drop, burn }) });
`;

const Link = Schema.Struct({ url: Schema.String });
const Release = Schema.Struct({ version: Schema.String });
const Deployed = Schema.Struct({ app: Schema.Struct({ id: Schema.String }) });
const Asked = Schema.Struct({
  status: Schema.Literal("approval-required"),
  requestId: Schema.String,
});
const Calls = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      tool: Schema.NullOr(Schema.String),
      kind: Schema.NullOr(Schema.String),
      status: Schema.String,
      app: Schema.Struct({ id: Schema.String }),
    }),
  ),
  next: Schema.optional(Schema.String),
  total: Schema.Number,
});

const dashboard = Effect.gen(function* () {
  const host = yield* localHost;
  const administrator = yield* host.http();
  const browser = yield* host.http({ credential: "none", origin: host.baseUrl });
  const send = (client: typeof browser, request: HttpClientRequest.HttpClientRequest) =>
    client.execute(request).pipe(
      Effect.flatMap((response) =>
        Effect.map(response.text, (text) => ({ status: response.status, text })),
      ),
      Effect.scoped,
      Effect.orDie,
    );
  const ok = <A>(
    schema: Schema.Codec<A, unknown>,
    client: typeof browser,
    request: HttpClientRequest.HttpClientRequest,
  ) =>
    send(client, request).pipe(
      Effect.flatMap(({ status, text }) =>
        status === 200
          ? Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text)
          : Effect.die(new Error(`${request.method} ${request.url} answered ${status}: ${text}`)),
      ),
      Effect.orDie,
    );
  const post = (path: string, body: unknown) =>
    HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(path), body);

  const link = yield* ok(Link, administrator, HttpClientRequest.post("/auth/pair"));
  yield* ok(
    Schema.Struct({ authenticated: Schema.Literal(true) }),
    browser,
    post("/auth/exchange", { token: new URL(link.url).hash.replace("#pair=", "") }),
  );
  const { version } = yield* ok(
    Release,
    administrator,
    HttpClientRequest.get("/api/framework/release"),
  );

  const deploy = (name: string) =>
    ok(
      Deployed,
      administrator,
      post("/v1/apps/deploy", {
        owner: "local",
        name,
        files: [
          { path: "index.ts", content: shelf },
          {
            path: "package.json",
            content: JSON.stringify({
              name: "app",
              private: true,
              type: "module",
              dependencies: { apps: version },
            }),
          },
        ],
      }),
    ).pipe(Effect.map(({ app }) => app.id));
  const runRequest = (app: string, tool: string) =>
    post(`/dashboard/api/apps/${app}/tools/run`, { tool, input: {} });
  const run = (app: string, tool: string) => send(browser, runRequest(app, tool));
  const decline = (app: string, tool: string) =>
    Effect.gen(function* () {
      const { requestId } = yield* ok(Asked, browser, runRequest(app, tool));
      yield* ok(
        Schema.Struct({ status: Schema.Literal("answered") }),
        browser,
        post(`/dashboard/api/apps/${app}/tools/approvals/${requestId}`, {
          response: { action: "decline" },
        }),
      );
    });
  const calls = (query: Readonly<Record<string, string>>) =>
    ok(
      Calls,
      browser,
      HttpClientRequest.get(`/dashboard/api/tool-calls?${new URLSearchParams(query)}`),
    );
  return { deploy, run, decline, calls };
});

type Page = typeof Calls.Type;
const seen = (page: Page) => ({
  calls: page.items.map((call) => `${call.tool} ${call.status}`).toSorted(),
  total: page.total,
});

tests(declarations, {
  "changes-only": () =>
    Effect.gen(function* () {
      const { deploy, run, decline, calls } = yield* dashboard;
      const app = yield* deploy("Shelf");
      yield* run(app, "look");
      yield* run(app, "add");
      yield* run(app, "drop");
      yield* decline(app, "burn");
      expect(seen(yield* calls({ kind: "mutation" }))).toEqual({
        calls: ["add succeeded", "burn denied", "drop failed"],
        total: 3,
      });
      expect(seen(yield* calls({}))).toEqual({
        calls: ["add succeeded", "burn denied", "drop failed", "look succeeded"],
        total: 4,
      });
    }),
  "reads-only": () =>
    Effect.gen(function* () {
      const { deploy, run, calls } = yield* dashboard;
      const app = yield* deploy("Shelf");
      yield* run(app, "look");
      yield* run(app, "add");
      expect(seen(yield* calls({ kind: "query" }))).toEqual({
        calls: ["look succeeded"],
        total: 1,
      });
    }),
  "combines-with-filters": () =>
    Effect.gen(function* () {
      const { deploy, run, calls } = yield* dashboard;
      const shelfApp = yield* deploy("Shelf");
      const atticApp = yield* deploy("Attic");
      for (const app of [shelfApp, atticApp]) {
        yield* run(app, "look");
        yield* run(app, "add");
      }
      yield* run(shelfApp, "drop");
      const inAttic = yield* calls({ kind: "mutation", app: atticApp });
      expect(seen(inAttic)).toEqual({ calls: ["add succeeded"], total: 1 });
      expect(inAttic.items.map((call) => call.app.id)).toEqual([atticApp]);
      expect(seen(yield* calls({ kind: "mutation", status: "succeeded" }))).toEqual({
        calls: ["add succeeded", "add succeeded"],
        total: 2,
      });
      expect(seen(yield* calls({ kind: "mutation", search: "shelf" }))).toEqual({
        calls: ["add succeeded", "drop failed"],
        total: 2,
      });
      expect(seen(yield* calls({ kind: "query", status: "failed" }))).toEqual({
        calls: [],
        total: 0,
      });
      const reference = inAttic.items[0]?.id ?? "";
      const found = yield* calls({ kind: "query", search: reference });
      expect(found.items.map((call) => call.id)).toEqual([reference]);
    }),
  "older-pages": () =>
    Effect.gen(function* () {
      const { deploy, run, calls } = yield* dashboard;
      const app = yield* deploy("Shelf");
      for (const tool of ["add", "look", "add", "look", "add", "look"]) yield* run(app, tool);
      const first = yield* calls({ kind: "mutation", limit: "2" });
      expect(seen(first)).toEqual({ calls: ["add succeeded", "add succeeded"], total: 3 });
      const second = yield* calls({ kind: "mutation", limit: "2", cursor: first.next ?? "" });
      expect(seen(second)).toEqual({ calls: ["add succeeded"], total: 3 });
      expect(second.next).toBeUndefined();
      expect(new Set([...first.items, ...second.items].map((call) => call.id)).size).toBe(3);
    }),
  "unrecorded-kind": () =>
    Effect.gen(function* () {
      const { deploy, run, calls } = yield* dashboard;
      const app = yield* deploy("Shelf");
      yield* run(app, "look");
      yield* run(app, "add");
      yield* run(app, "missing");
      const kinds = (page: Page) => page.items.map((call) => String(call.kind)).toSorted();
      expect(kinds(yield* calls({}))).toEqual(["mutation", "null", "query"]);
      expect(kinds(yield* calls({ kind: "query" }))).toEqual(["query"]);
      expect(kinds(yield* calls({ kind: "mutation" }))).toEqual(["mutation"]);
    }),
});
