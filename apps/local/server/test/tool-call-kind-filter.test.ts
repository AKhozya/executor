import { expect } from "@effect/vitest";
import { localHost, tests } from "@executor-js/lab";
import { Effect, Option, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./tool-call-kind-filter.verifies.ts";

const ledger = `import { defineApp, mutation, object, query, router } from "apps";
import { always } from "apps/operations/approval";

const balance = query({ description: "Read the balance", input: object({}) }, async () => ({ balance: 0 }));
const audit = query({ description: "Audit the ledger", input: object({}) }, async () => {
  throw new Error("The auditor is away.");
});
const post = mutation({ description: "Post an entry", input: object({}) }, async () => ({ posted: true }));
const refund = mutation({ description: "Refund an entry", input: object({}) }, async () => {
  throw new Error("Nothing to refund.");
});
const close = mutation(
  { description: "Close the ledger", input: object({}), approval: always() },
  async () => ({ closed: true }),
);

export default defineApp({}, { tools: router({ balance, audit, post, refund, close }) });
`;

const Release = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));
const Deployed = Schema.fromJsonString(
  Schema.Struct({ app: Schema.Struct({ id: Schema.String }) }),
);
const Paused = Schema.fromJsonString(Schema.Struct({ requestId: Schema.String }));
const Page = Schema.fromJsonString(
  Schema.Struct({
    items: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        tool: Schema.NullOr(Schema.String),
        kind: Schema.NullOr(Schema.String),
        status: Schema.String,
        run: Schema.NullOr(Schema.Struct({ id: Schema.String })),
      }),
    ),
    next: Schema.optional(Schema.String),
    total: Schema.Number,
  }),
);
type Listed = typeof Page.Type;
const Refusal = Schema.fromJsonString(Schema.Struct({ _tag: Schema.String }));

const shown = (page: Listed) =>
  page.items.map((item) => `${item.tool ?? "no tool"} ${item.status}`).toSorted();
const listing = (page: Listed) => ({ calls: shown(page), total: page.total });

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
  const post = (path: string, body: { readonly [key: string]: unknown }) =>
    answer(HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(path), body));
  const release = yield* answer(HttpClientRequest.get("/api/framework/release"));
  const { version } = Schema.decodeUnknownSync(Release)(release.text);
  const deploy = (name: string) =>
    post("/v1/apps/deploy", {
      owner: "local",
      name,
      files: [
        { path: "index.ts", content: ledger },
        {
          path: "package.json",
          content: JSON.stringify({
            name: "ledger",
            private: true,
            type: "module",
            dependencies: { apps: version },
          }),
        },
      ],
    }).pipe(Effect.map(({ text }) => Schema.decodeUnknownSync(Deployed)(text).app.id));
  const call = (app: string, tool: string) => post("/v1/tools/call", { app, tool, input: {} });
  const ask = (app: string) =>
    call(app, "close").pipe(
      Effect.map(({ text }) => Schema.decodeUnknownSync(Paused)(text).requestId),
    );
  const decline = (requestId: string) =>
    post("/v1/tools/resume", { requestId, response: { action: "decline" } });
  const list = (query: Readonly<Record<string, string>>) =>
    answer(
      HttpClientRequest.get("/dashboard/api/tool-calls").pipe(
        HttpClientRequest.setUrlParams(query),
      ),
    );
  const listed = (query: Readonly<Record<string, string>>) =>
    list(query).pipe(Effect.map(({ text }) => Schema.decodeUnknownSync(Page)(text)));
  return { host, deploy, call, ask, decline, list, listed };
});

tests(declarations, {
  "lists-one-kind-whatever-the-status": () =>
    Effect.gen(function* () {
      const { host, deploy, call, ask, decline, listed } = yield* started;
      const app = yield* deploy("Ledger");
      yield* ask(app);
      yield* host.clock.advance("16 minutes");
      yield* call(app, "balance");
      yield* call(app, "audit");
      yield* call(app, "post");
      yield* call(app, "refund");
      yield* call(app, "missing");
      yield* decline(yield* ask(app));
      yield* ask(app);
      const changes = yield* listed({ kind: "mutation" });
      expect(listing(changes)).toEqual({
        calls: [
          "close awaiting-approval",
          "close denied",
          "close expired",
          "post succeeded",
          "refund failed",
        ],
        total: 5,
      });
      expect(changes.items.map((item) => item.kind)).toEqual(changes.items.map(() => "mutation"));
      const reads = yield* listed({ kind: "query" });
      expect(listing(reads)).toEqual({ calls: ["audit failed", "balance succeeded"], total: 2 });
      expect(reads.items.map((item) => item.kind)).toEqual(["query", "query"]);
      const every = yield* listed({});
      expect(every.total).toBe(8);
      expect(every.items.filter((item) => item.kind === null).map((item) => item.status)).toEqual([
        "failed",
      ]);
    }),
  "combines-with-other-filters": () =>
    Effect.gen(function* () {
      const { host, deploy, call, listed } = yield* started;
      const app = yield* deploy("Ledger");
      const other = yield* deploy("Archive");
      yield* call(app, "balance");
      yield* call(app, "post");
      yield* call(app, "refund");
      yield* call(other, "post");
      const mcp = yield* host.mcp;
      yield* mcp.callTool("execute", {
        code: "await tools.ledger.balance({}); return await tools.ledger.post({});",
      });
      const matching = (query: Readonly<Record<string, string>>) =>
        listed({ kind: "mutation", ...query }).pipe(Effect.map(listing));
      const posts = (count: number) => ({
        calls: Array.from({ length: count }, () => "post succeeded"),
        total: count,
      });
      expect(yield* matching({ status: "succeeded" })).toEqual(posts(3));
      expect(yield* matching({ status: "failed" })).toEqual({
        calls: ["refund failed"],
        total: 1,
      });
      expect(yield* matching({ app: other })).toEqual(posts(1));
      expect(yield* matching({ tool: "refund" })).toEqual({ calls: ["refund failed"], total: 1 });
      expect(yield* matching({ tool: "balance" })).toEqual({ calls: [], total: 0 });
      expect(yield* matching({ search: "archive" })).toEqual(posts(1));
      expect(yield* matching({ search: "balance" })).toEqual({ calls: [], total: 0 });
      expect(yield* matching({ source: "agent" })).toEqual(posts(1));
      expect(yield* matching({ agent: "nobody" })).toEqual({ calls: [], total: 0 });
      expect(yield* matching({ connection: "nothing" })).toEqual({ calls: [], total: 0 });
      expect(yield* matching({ range: "24h", app, status: "succeeded" })).toEqual(posts(2));
      const runs = (yield* listed({})).items.flatMap((item) =>
        item.run === null ? [] : [item.run.id],
      );
      expect(runs).toHaveLength(2);
      expect(yield* matching({ run: runs[0] ?? "" })).toEqual(posts(1));
    }),
  "pages-within-one-kind": () =>
    Effect.gen(function* () {
      const { deploy, call, listed } = yield* started;
      const app = yield* deploy("Ledger");
      for (const tool of ["post", "balance", "refund", "missing", "post", "balance", "post"])
        yield* call(app, tool);
      const query = { kind: "mutation", limit: "3" };
      const first = yield* listed(query);
      expect({ kinds: first.items.map((item) => item.kind), total: first.total }).toEqual({
        kinds: ["mutation", "mutation", "mutation"],
        total: 4,
      });
      expect(first.next).toBeTypeOf("string");
      const rest = yield* listed({ ...query, cursor: first.next ?? "" });
      expect({ total: rest.total, next: rest.next }).toEqual({ total: 4, next: undefined });
      expect([...shown(first), ...shown(rest)].toSorted()).toEqual([
        "post succeeded",
        "post succeeded",
        "post succeeded",
        "refund failed",
      ]);
      expect(new Set([...first.items, ...rest.items].map((item) => item.id)).size).toBe(4);
      const every = yield* listed({});
      expect(every.total).toBe(7);
      expect(every.items.map((item) => String(item.kind)).toSorted()).toEqual([
        "mutation",
        "mutation",
        "mutation",
        "mutation",
        "null",
        "query",
        "query",
      ]);
    }),
  "reference-ignores-kind": () =>
    Effect.gen(function* () {
      const { deploy, call, listed } = yield* started;
      const app = yield* deploy("Ledger");
      yield* call(app, "post");
      yield* call(app, "balance");
      yield* call(app, "missing");
      const every = yield* listed({});
      expect(listing(yield* listed({ kind: "query", search: "ledger" }))).toEqual({
        calls: ["balance succeeded"],
        total: 1,
      });
      for (const { id } of every.items)
        for (const kind of ["query", "mutation"]) {
          const found = yield* listed({ kind, search: id });
          expect({ ids: found.items.map((item) => item.id), total: found.total }).toEqual({
            ids: [id],
            total: 1,
          });
        }
    }),
  "refuses-an-unknown-kind": () =>
    Effect.gen(function* () {
      const { list } = yield* started;
      const refused = (query: Readonly<Record<string, string>>) =>
        list(query).pipe(
          Effect.map(({ status, text }) => ({
            status,
            error: Schema.decodeUnknownOption(Refusal)(text).pipe(Option.getOrUndefined)?._tag,
          })),
        );
      const unknown = yield* refused({ kind: "other" });
      expect(unknown).toEqual({ status: 400, error: "RequestInvalid" });
      expect(unknown).toEqual(yield* refused({ status: "other" }));
      expect((yield* list({ kind: "" })).status).toBe(400);
      expect((yield* list({ kind: "query" })).status).toBe(200);
      expect((yield* list({ kind: "mutation" })).status).toBe(200);
    }),
});
