import { expect } from "@effect/vitest";
import { localHost, tests } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./activity-kind-filter.verifies.ts";

interface Tool {
  readonly kind: "query" | "mutation";
  readonly destructiveHint?: boolean;
  readonly approval?: true;
  readonly fails?: true;
}

const source = (tools: Readonly<Record<string, Tool>>) => `import {
  defineApp,
  mutation,
  object,
  query,
  router,
} from "apps";
import { always } from "apps/operations/approval";

export default defineApp({}, { tools: router({
${Object.entries(tools)
  .map(
    ([name, tool]) => `  ${name}: ${tool.kind}(
    {
      description: "The ${name} tool",
      input: object({}),
      ${tool.destructiveHint === undefined ? "" : `annotations: { destructiveHint: ${tool.destructiveHint} },`}
      ${tool.approval === undefined ? "" : "approval: always(),"}
    },
    async () => {
      ${tool.fails === undefined ? "return { done: true };" : 'throw new Error("The notes are locked.");'}
    },
  ),`,
  )
  .join("\n")}
}) });
`;

const Release = Schema.Struct({ version: Schema.String });
const Deployed = Schema.Struct({ app: Schema.Struct({ id: Schema.String }) });
const Paused = Schema.Struct({
  status: Schema.Literal("approval-required"),
  requestId: Schema.String,
});
const Page = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      tool: Schema.NullOr(Schema.String),
      kind: Schema.NullOr(Schema.String),
      status: Schema.String,
      app: Schema.Struct({ name: Schema.NullOr(Schema.String) }),
    }),
  ),
  next: Schema.optional(Schema.String),
  total: Schema.Number,
});
const Refusal = Schema.Struct({ _tag: Schema.String });

type Query = Readonly<Record<string, string>>;

const decoded = <A>(schema: Schema.Decoder<A>, text: string) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text).pipe(Effect.orDie);

const client = Effect.gen(function* () {
  const host = yield* localHost;
  const http = yield* host.http();
  const send = (request: HttpClientRequest.HttpClientRequest) =>
    http.execute(request).pipe(
      Effect.flatMap((response) =>
        Effect.map(response.text, (text) => ({ status: response.status, text })),
      ),
      Effect.scoped,
      Effect.orDie,
    );
  const post = (path: string, body: { readonly [key: string]: unknown }) =>
    send(HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(path), body));
  const { version } = yield* decoded(
    Release,
    (yield* send(HttpClientRequest.get("/api/framework/release"))).text,
  );
  const deploy = (
    target: { readonly name: string } | { readonly app: string },
    tools: Readonly<Record<string, Tool>>,
  ) =>
    Effect.gen(function* () {
      const answer = yield* post("/v1/apps/deploy", {
        owner: "local",
        ...target,
        files: [
          { path: "index.ts", content: source(tools) },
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
      });
      if (answer.status !== 200)
        return yield* Effect.die(new Error(`deploying answered ${answer.status}: ${answer.text}`));
      return (yield* decoded(Deployed, answer.text)).app.id;
    });
  const call = (app: string, tool: string, kind?: "query" | "mutation") =>
    post("/v1/tools/call", { app, tool, input: {}, ...(kind === undefined ? {} : { kind }) });
  const ask = (app: string, tool: string) =>
    Effect.flatMap(call(app, tool), ({ text }) => decoded(Paused, text)).pipe(
      Effect.map(({ requestId }) => requestId),
    );
  const answer = (requestId: string, action: "accept" | "decline") =>
    post("/v1/tools/resume", { requestId, response: { action } });
  const request = (query: Query) =>
    send(
      HttpClientRequest.get("/dashboard/api/tool-calls").pipe(
        HttpClientRequest.setUrlParams(query),
      ),
    );
  const page = (query: Query) =>
    Effect.gen(function* () {
      const answer = yield* request(query);
      if (answer.status !== 200)
        return yield* Effect.die(
          new Error(`listing ${JSON.stringify(query)} answered ${answer.status}: ${answer.text}`),
        );
      return yield* decoded(Page, answer.text);
    });
  const listed = (query: Query) =>
    Effect.map(page(query), ({ items, total }) => ({
      calls: items.map((item) => `${item.tool ?? "unknown tool"}: ${item.status}`).toSorted(),
      total,
    }));
  return { host, deploy, call, ask, answer, request, page, listed };
});

const calls = (...expected: ReadonlyArray<string>) => ({
  calls: expected.toSorted(),
  total: expected.length,
});

tests(declarations, {
  "write-and-read-in-every-status": () =>
    Effect.gen(function* () {
      const { host, deploy, call, ask, answer, listed } = yield* client;
      const app = yield* deploy(
        { name: "Notes" },
        {
          list: { kind: "query" },
          list_locked: { kind: "query", fails: true },
          add: { kind: "mutation" },
          add_locked: { kind: "mutation", fails: true },
          publish: { kind: "mutation", approval: true },
        },
      );
      yield* ask(app, "publish");
      yield* host.clock.advance("16 minutes");
      yield* answer(yield* ask(app, "publish"), "decline");
      yield* ask(app, "publish");
      yield* call(app, "list");
      yield* call(app, "list_locked");
      yield* call(app, "add");
      yield* call(app, "add_locked");
      yield* call(app, "missing");
      const writes = [
        "add: succeeded",
        "add_locked: failed",
        "publish: awaiting-approval",
        "publish: denied",
        "publish: expired",
      ];
      const reads = ["list: succeeded", "list_locked: failed"];
      expect(yield* listed({ kind: "write" })).toEqual(calls(...writes));
      expect(yield* listed({ kind: "read" })).toEqual(calls(...reads));
      expect(yield* listed({ kind: "destructive" })).toEqual(calls());
      expect(yield* listed({})).toEqual(calls(...writes, ...reads, "unknown tool: failed"));
    }),
  "destructive-is-a-declared-write": () =>
    Effect.gen(function* () {
      const { deploy, call, ask, answer, listed } = yield* client;
      const app = yield* deploy(
        { name: "Notes" },
        {
          list: { kind: "query", destructiveHint: true },
          add: { kind: "mutation" },
          replace: { kind: "mutation", destructiveHint: false },
          erase: { kind: "mutation", destructiveHint: true },
          erase_named: { kind: "mutation", destructiveHint: true },
          erase_locked: { kind: "mutation", destructiveHint: true, fails: true },
          erase_all: { kind: "mutation", destructiveHint: true, approval: true },
        },
      );
      yield* call(app, "list");
      yield* call(app, "add");
      yield* call(app, "replace");
      yield* call(app, "erase");
      yield* call(app, "erase_named", "mutation");
      yield* call(app, "erase_locked");
      yield* ask(app, "erase_all");
      yield* answer(yield* ask(app, "erase_all"), "decline");
      yield* answer(yield* ask(app, "erase_all"), "accept");
      const destructive = [
        "erase: succeeded",
        "erase_all: awaiting-approval",
        "erase_all: denied",
        "erase_all: succeeded",
        "erase_locked: failed",
        "erase_named: succeeded",
      ];
      expect(yield* listed({ kind: "destructive" })).toEqual(calls(...destructive));
      expect(yield* listed({ kind: "write" })).toEqual(
        calls(...destructive, "add: succeeded", "replace: succeeded"),
      );
      expect(yield* listed({ kind: "read" })).toEqual(calls("list: succeeded"));
    }),
  "redeploy-does-not-move-calls": () =>
    Effect.gen(function* () {
      const { deploy, call, listed } = yield* client;
      const app = yield* deploy(
        { name: "Notes" },
        { tidy: { kind: "mutation" }, erase: { kind: "mutation", destructiveHint: true } },
      );
      yield* call(app, "tidy");
      yield* call(app, "erase");
      yield* deploy(
        { app },
        { tidy: { kind: "mutation", destructiveHint: true }, erase: { kind: "mutation" } },
      );
      expect(yield* listed({ kind: "destructive" })).toEqual(calls("erase: succeeded"));
      expect(yield* listed({ kind: "write" })).toEqual(
        calls("erase: succeeded", "tidy: succeeded"),
      );
      yield* call(app, "tidy");
      yield* call(app, "erase");
      expect(yield* listed({ kind: "destructive" })).toEqual(
        calls("erase: succeeded", "tidy: succeeded"),
      );
      expect(yield* listed({ kind: "write" })).toEqual(
        calls("erase: succeeded", "erase: succeeded", "tidy: succeeded", "tidy: succeeded"),
      );
    }),
  "combines-with-the-other-filters": () =>
    Effect.gen(function* () {
      const { deploy, call, page, listed } = yield* client;
      const notes = yield* deploy(
        { name: "Notes" },
        {
          list: { kind: "query" },
          add: { kind: "mutation" },
          add_locked: { kind: "mutation", fails: true },
        },
      );
      const tasks = yield* deploy(
        { name: "Tasks" },
        { show: { kind: "query" }, finish: { kind: "mutation" } },
      );
      yield* call(notes, "add");
      yield* call(notes, "list");
      yield* call(notes, "add_locked");
      yield* call(tasks, "show");
      yield* call(tasks, "finish");
      expect(yield* listed({ kind: "write", status: "succeeded" })).toEqual(
        calls("add: succeeded", "finish: succeeded"),
      );
      expect(yield* listed({ kind: "write", app: notes })).toEqual(
        calls("add: succeeded", "add_locked: failed"),
      );
      expect(yield* listed({ kind: "read", search: "notes" })).toEqual(calls("list: succeeded"));
      const [read] = (yield* page({ kind: "read", app: tasks })).items;
      expect(read?.tool).toBe("show");
      expect(yield* listed({ kind: "write", search: read?.id ?? "" })).toEqual(
        calls("show: succeeded"),
      );
      expect(yield* listed({ kind: "destructive", search: read?.id ?? "" })).toEqual(
        calls("show: succeeded"),
      );
    }),
  "pages-through-one-kind": () =>
    Effect.gen(function* () {
      const { host, deploy, call, page } = yield* client;
      const app = yield* deploy(
        { name: "Notes" },
        {
          list: { kind: "query" },
          add: { kind: "mutation" },
          edit: { kind: "mutation" },
          archive: { kind: "mutation" },
        },
      );
      for (const tool of ["add", "list", "edit", "list", "archive"]) {
        yield* call(app, tool);
        yield* host.clock.advance("1 second");
      }
      const toolsOf = (from: typeof Page.Type) => from.items.map((item) => item.tool);
      const first = yield* page({ kind: "write", limit: "2" });
      expect({ tools: toolsOf(first), total: first.total }).toEqual({
        tools: ["archive", "edit"],
        total: 3,
      });
      const second = yield* page({ kind: "write", limit: "2", cursor: first.next ?? "" });
      expect({ tools: toolsOf(second), total: second.total, next: second.next }).toEqual({
        tools: ["add"],
        total: 3,
        next: undefined,
      });
    }),
  "filters-items-and-total": () =>
    Effect.gen(function* () {
      const { deploy, call, page } = yield* client;
      const app = yield* deploy(
        { name: "Notes" },
        {
          list: { kind: "query" },
          add: { kind: "mutation" },
          erase: { kind: "mutation", destructiveHint: true },
        },
      );
      for (const tool of ["list", "add", "erase", "missing"]) yield* call(app, tool);
      const kinds = (query: Query) =>
        Effect.map(page(query), ({ items, total }) => ({
          items: Object.fromEntries(items.map((item) => [item.tool ?? "unknown tool", item.kind])),
          total,
        }));
      expect(yield* kinds({ kind: "write" })).toEqual({
        items: { add: "mutation", erase: "mutation" },
        total: 2,
      });
      expect(yield* kinds({ kind: "destructive" })).toEqual({
        items: { erase: "mutation" },
        total: 1,
      });
      expect(yield* kinds({ kind: "read" })).toEqual({ items: { list: "query" }, total: 1 });
      expect(yield* kinds({})).toEqual({
        items: { list: "query", add: "mutation", erase: "mutation", "unknown tool": null },
        total: 4,
      });
    }),
  "refuses-an-unknown-kind": () =>
    Effect.gen(function* () {
      const { request } = yield* client;
      const refusal = (query: Query) =>
        Effect.gen(function* () {
          const { status, text } = yield* request(query);
          return { status, tag: status === 200 ? "" : (yield* decoded(Refusal, text))._tag };
        });
      const refused = { status: 400, tag: "RequestInvalid" };
      expect(yield* refusal({ kind: "mutation" })).toEqual(refused);
      expect(yield* refusal({ kind: "everything" })).toEqual(refused);
      expect(yield* refusal({ status: "everything" })).toEqual(refused);
    }),
});
