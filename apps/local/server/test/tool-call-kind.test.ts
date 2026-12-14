import { expect } from "@effect/vitest";
import { localHost, tests } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./tool-call-kind.verifies.ts";

const ledger = `import { defineApp, mutation, object, query, router } from "apps";

const read_entries = query(
  { description: "Read the ledger's entries", input: object({}) },
  async () => ({ entries: [] }),
);
const misread = query(
  { description: "Read a page of the ledger that is torn out", input: object({}) },
  async () => {
    throw new Error("The page is torn out.");
  },
);
const add_entry = mutation(
  { description: "Add an entry to the ledger", input: object({}) },
  async () => ({ added: true }),
);
const strike_entry = mutation(
  { description: "Strike an entry from the ledger", input: object({}) },
  async () => {
    throw new Error("The ledger is locked.");
  },
);

export default defineApp({}, { tools: router({ read_entries, misread, add_entry, strike_entry }) });
`;

const Deployed = Schema.Struct({ app: Schema.Struct({ id: Schema.String }) });
const Release = Schema.Struct({ version: Schema.String });
const Listed = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      tool: Schema.NullOr(Schema.String),
      kind: Schema.NullOr(Schema.String),
      status: Schema.String,
    }),
  ),
  total: Schema.Number,
});

interface ListAnswer {
  readonly status: number;
  readonly page: typeof Listed.Type | undefined;
}

const setup = Effect.gen(function* () {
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
  const { version } = yield* answer(HttpClientRequest.get("/api/framework/release")).pipe(
    Effect.flatMap(({ text }) => Schema.decodeUnknownEffect(Schema.fromJsonString(Release))(text)),
    Effect.orDie,
  );
  const deploy = (name: string, content: string) =>
    answer(
      HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post("/v1/apps/deploy"), {
        owner: "local",
        name,
        files: [
          { path: "index.ts", content },
          {
            path: "package.json",
            content: JSON.stringify({
              name: name.toLowerCase(),
              private: true,
              type: "module",
              dependencies: { apps: version },
            }),
          },
        ],
      }),
    ).pipe(
      Effect.tap(({ status, text }) =>
        status === 200
          ? Effect.void
          : Effect.die(new Error(`deploying ${name} answered ${status}: ${text}`)),
      ),
    );
  const { app } = yield* deploy("Ledger", ledger).pipe(
    Effect.flatMap(({ text }) => Schema.decodeUnknownEffect(Schema.fromJsonString(Deployed))(text)),
    Effect.orDie,
  );
  const mcp = yield* host.mcp;
  for (const tool of ["read_entries", "misread", "add_entry", "strike_entry"])
    yield* mcp
      .callTool("call", { calls: [{ path: `tools.ledger.${tool}`, input: {} }] })
      .pipe(Effect.ignore);
  yield* answer(
    HttpClientRequest.bodyJsonUnsafe(
      HttpClientRequest.post(`/dashboard/api/apps/${app.id}/tools/run`),
      { tool: "unknown_tool", input: {} },
    ),
  );
  const list = (query: string): Effect.Effect<ListAnswer> =>
    answer(HttpClientRequest.get(`/dashboard/api/tool-calls${query}`)).pipe(
      Effect.flatMap(({ status, text }): Effect.Effect<ListAnswer, Schema.SchemaError> =>
        status === 200
          ? Schema.decodeUnknownEffect(Schema.fromJsonString(Listed))(text).pipe(
              Effect.map((page) => ({ status, page })),
            )
          : Effect.succeed({ status, page: undefined }),
      ),
      Effect.orDie,
    );
  return { list };
});

const toolsOf = (page: typeof Listed.Type | undefined) =>
  (page?.items ?? []).map((item) => `${item.tool ?? "?"}:${item.kind ?? "null"}`).sort();

tests(declarations, {
  "kind-narrows-list": () =>
    Effect.gen(function* () {
      const { list } = yield* setup;
      const all = yield* list("");
      const kinds = new Set(all.page?.items.map((item) => item.kind));
      expect(kinds).toEqual(new Set(["query", "mutation", null]));

      const mutations = yield* list("?kind=mutation");
      expect(mutations.status).toBe(200);
      expect(toolsOf(mutations.page)).toEqual(["add_entry:mutation", "strike_entry:mutation"]);
      expect(mutations.page?.total).toBe(2);

      const reads = yield* list("?kind=query");
      expect(reads.status).toBe(200);
      expect(toolsOf(reads.page)).toEqual(["misread:query", "read_entries:query"]);
      expect(reads.page?.total).toBe(2);
    }),
  "no-kind-lists-all-and-invalid-kind-refused": () =>
    Effect.gen(function* () {
      const { list } = yield* setup;
      const all = yield* list("");
      expect(all.status).toBe(200);
      const kinds = all.page?.items.map((item) => item.kind) ?? [];
      expect(kinds.filter((kind) => kind === "query")).toHaveLength(2);
      expect(kinds.filter((kind) => kind === "mutation")).toHaveLength(2);
      expect(kinds).toContain(null);
      expect(all.page?.total).toBe(kinds.length);

      const destructive = yield* list("?kind=destructive");
      expect(destructive.status).toBe(400);
      const invalidStatus = yield* list("?status=destructive");
      expect(invalidStatus.status).toBe(400);
    }),
  "kind-combines-and-yields-to-reference": () =>
    Effect.gen(function* () {
      const { list } = yield* setup;
      const failedMutations = yield* list("?status=failed&kind=mutation");
      expect(failedMutations.status).toBe(200);
      expect(toolsOf(failedMutations.page)).toEqual(["strike_entry:mutation"]);
      expect(failedMutations.page?.total).toBe(1);

      const all = yield* list("");
      const read = all.page?.items.find((item) => item.tool === "read_entries");
      expect(read?.id).toMatch(/^call_/u);
      const referenced = yield* list(`?kind=mutation&search=${encodeURIComponent(read?.id ?? "")}`);
      expect(referenced.status).toBe(200);
      expect(toolsOf(referenced.page)).toEqual(["read_entries:query"]);
    }),
});
