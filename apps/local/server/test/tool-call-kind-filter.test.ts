import { expect } from "@effect/vitest";
import { localHost, tests } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./tool-call-kind-filter.verifies.ts";

const journal = `import { defineApp, mutation, object, query, router } from "apps";
import { always } from "apps/operations/approval";

const read = query({ description: "Read a page", input: object({}) }, async () => ({ page: 1 }));
const misread = query({ description: "Read a torn page", input: object({}) }, async () => {
  throw new Error("The page is torn.");
});
const write = mutation({ description: "Write a page", input: object({}) }, async () => ({
  written: true,
}));
const smudge = mutation({ description: "Write with wet ink", input: object({}) }, async () => {
  throw new Error("The ink is wet.");
});
const seal = mutation(
  { description: "Seal the journal", input: object({}), approval: always() },
  async () => ({ sealed: true }),
);

export default defineApp({}, { tools: router({ read, misread, write, smudge, seal }) });
`;

const Deployed = Schema.Struct({ app: Schema.Struct({ id: Schema.String }) });
const Release = Schema.Struct({ version: Schema.String });
const Pending = Schema.Struct({ requestId: Schema.String });
const Page = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      tool: Schema.NullOr(Schema.String),
      kind: Schema.NullOr(Schema.String),
      status: Schema.String,
    }),
  ),
  next: Schema.optional(Schema.String),
  total: Schema.Number,
});

const started = Effect.gen(function* () {
  const host = yield* localHost;
  const client = yield* host.http();
  const answer = (request: HttpClientRequest.HttpClientRequest) =>
    client.execute(request).pipe(
      Effect.flatMap((response) =>
        Effect.map(response.text, (text) => ({ status: response.status, text })),
      ),
      Effect.scoped,
      Effect.orDie,
    );
  const decoded = <A>(
    schema: Schema.Decoder<A>,
    { status, text }: { readonly status: number; readonly text: string },
  ) =>
    status === 200
      ? Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text).pipe(Effect.orDie)
      : Effect.die(new Error(`the server answered ${status}: ${text}`));
  const post = (path: string, body: { readonly [key: string]: unknown }) =>
    answer(HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(path), body));

  const { version } = yield* decoded(
    Release,
    yield* answer(HttpClientRequest.get("/api/framework/release")),
  );
  const packageJson = JSON.stringify({
    name: "app",
    private: true,
    type: "module",
    dependencies: { apps: version },
  });
  const deploy = (name: string) =>
    Effect.gen(function* () {
      const deployed = yield* post("/v1/apps/deploy", {
        owner: "local",
        name,
        files: [
          { path: "index.ts", content: journal },
          { path: "package.json", content: packageJson },
        ],
      });
      return (yield* decoded(Deployed, deployed)).app.id;
    });
  const call = (app: string, tool: string) =>
    post("/v1/tools/call", { app, tool, input: {} }).pipe(
      Effect.tap(() => host.clock.advance("1 second")),
    );
  const ask = (app: string) =>
    call(app, "seal").pipe(
      Effect.flatMap((asked) => decoded(Pending, asked)),
      Effect.map(({ requestId }) => requestId),
    );
  const decline = (requestId: string) =>
    post("/v1/tools/resume", { requestId, response: { action: "decline" } });
  const request = (query: Readonly<Record<string, string>>) =>
    answer(
      HttpClientRequest.get("/dashboard/api/tool-calls").pipe(
        HttpClientRequest.setUrlParams(query),
      ),
    );
  const list = (query: Readonly<Record<string, string>>) =>
    request(query).pipe(Effect.flatMap((page) => decoded(Page, page)));
  const tools = (query: Readonly<Record<string, string>>) =>
    list(query).pipe(
      Effect.map(({ items, total }) => ({ tools: items.map((item) => item.tool), total })),
    );
  return { host, deploy, call, ask, decline, request, list, tools };
});

tests(declarations, {
  "separates-reads-from-writes": () =>
    Effect.gen(function* () {
      const { deploy, call, tools } = yield* started;
      const app = yield* deploy("Journal");
      for (const tool of ["read", "write", "no_such_tool", "misread", "smudge"])
        yield* call(app, tool);
      expect({
        reads: yield* tools({ kind: "query" }),
        writes: yield* tools({ kind: "mutation" }),
        every: yield* tools({}),
      }).toEqual({
        reads: { tools: ["misread", "read"], total: 2 },
        writes: { tools: ["smudge", "write"], total: 2 },
        every: { tools: ["smudge", "misread", null, "write", "read"], total: 5 },
      });
    }),
  "writes-of-every-status": () =>
    Effect.gen(function* () {
      const { host, deploy, call, ask, decline, list } = yield* started;
      const app = yield* deploy("Journal");
      yield* ask(app);
      yield* host.clock.advance("16 minutes");
      yield* call(app, "read");
      yield* call(app, "write");
      yield* call(app, "smudge");
      yield* decline(yield* ask(app));
      yield* ask(app);
      const { items, total } = yield* list({ kind: "mutation" });
      expect({ calls: items.map((item) => [item.tool, item.status]), total }).toEqual({
        calls: [
          ["seal", "awaiting-approval"],
          ["seal", "denied"],
          ["smudge", "failed"],
          ["write", "succeeded"],
          ["seal", "expired"],
        ],
        total: 5,
      });
    }),
  "combines-with-other-filters": () =>
    Effect.gen(function* () {
      const { deploy, call, tools } = yield* started;
      const journalApp = yield* deploy("Journal");
      const diaryApp = yield* deploy("Diary");
      for (const tool of ["read", "misread", "write", "smudge"]) yield* call(journalApp, tool);
      yield* call(diaryApp, "read");
      yield* call(diaryApp, "write");
      expect({
        app: yield* tools({ kind: "mutation", app: diaryApp }),
        status: yield* tools({ kind: "mutation", status: "failed" }),
        search: yield* tools({ kind: "query", search: "journal" }),
        range: yield* tools({ kind: "mutation", range: "24h" }),
        together: yield* tools({
          kind: "query",
          app: journalApp,
          status: "failed",
          search: "read",
          range: "24h",
        }),
      }).toEqual({
        app: { tools: ["write"], total: 1 },
        status: { tools: ["smudge"], total: 1 },
        search: { tools: ["misread", "read"], total: 2 },
        range: { tools: ["write", "smudge", "write"], total: 3 },
        together: { tools: ["misread"], total: 1 },
      });
    }),
  "pages-through-one-kind": () =>
    Effect.gen(function* () {
      const { deploy, call, list } = yield* started;
      const app = yield* deploy("Journal");
      for (const tool of ["write", "read", "smudge", "misread", "write", "read"])
        yield* call(app, tool);
      const first = yield* list({ kind: "mutation", limit: "2" });
      const second = yield* list({ kind: "mutation", limit: "2", cursor: first.next ?? "" });
      const pages = [first, second];
      expect({
        tools: pages.map((page) => page.items.map((item) => item.tool)),
        totals: pages.map((page) => page.total),
        different: new Set(pages.flatMap((page) => page.items.map((item) => item.id))).size,
        more: pages.map((page) => page.next !== undefined),
      }).toEqual({
        tools: [["write", "smudge"], ["write"]],
        totals: [3, 3],
        different: 3,
        more: [true, false],
      });
    }),
  "reference-ignores-kind": () =>
    Effect.gen(function* () {
      const { deploy, call, list, tools } = yield* started;
      const app = yield* deploy("Journal");
      yield* call(app, "write");
      const reference = (yield* list({})).items.map((item) => item.id).join();
      yield* call(app, "read");
      expect({
        kindAlone: yield* tools({ kind: "query" }),
        withReference: yield* tools({ kind: "query", search: reference }),
      }).toEqual({
        kindAlone: { tools: ["read"], total: 1 },
        withReference: { tools: ["write"], total: 1 },
      });
    }),
  "answers-with-the-asked-kind": () =>
    Effect.gen(function* () {
      const { deploy, call, list } = yield* started;
      const app = yield* deploy("Journal");
      for (const tool of ["write", "no_such_tool", "read", "write"]) yield* call(app, tool);
      const kinds = (query: Readonly<Record<string, string>>) =>
        list(query).pipe(
          Effect.map(({ items, total }) => ({ kinds: items.map((item) => item.kind), total })),
        );
      expect({
        query: yield* kinds({ kind: "query" }),
        mutation: yield* kinds({ kind: "mutation" }),
        none: yield* kinds({}),
      }).toEqual({
        query: { kinds: ["query"], total: 1 },
        mutation: { kinds: ["mutation", "mutation"], total: 2 },
        none: { kinds: ["mutation", "query", null, "mutation"], total: 4 },
      });
    }),
  "refuses-other-kinds": () =>
    Effect.gen(function* () {
      const { request } = yield* started;
      const statusOf = (kind: string) => Effect.map(request({ kind }), ({ status }) => status);
      expect({
        write: yield* statusOf("write"),
        destructive: yield* statusOf("destructive"),
        upperCase: yield* statusOf("Query"),
        query: yield* statusOf("query"),
        mutation: yield* statusOf("mutation"),
      }).toEqual({ write: 400, destructive: 400, upperCase: 400, query: 200, mutation: 200 });
    }),
});
