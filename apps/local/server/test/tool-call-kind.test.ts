import { expect } from "@effect/vitest";
import { localHost, tests } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./tool-call-kind.verifies.ts";

const ledger = `import { defineApp, mutation, number, object, query, router, string } from "apps";
import { always } from "apps/operations/approval";

const read = query(
  { description: "Read the balance", input: object({}) },
  async () => ({ balance: 10 }),
);
const peek = query(
  { description: "Peek at an entry", input: object({ entry: number() }) },
  async (_ctx, { entry }) => ({ entry }),
);
const write = mutation(
  { description: "Write an entry", input: object({ note: string() }) },
  async (_ctx, { note }) => ({ written: note }),
);
const breaks = mutation(
  { description: "Write an entry that is refused", input: object({}) },
  async () => {
    throw new Error("The ledger is closed today.");
  },
);
const guarded = mutation(
  { description: "Write an entry after approval", input: object({}), approval: always() },
  async () => ({ written: true }),
);

export default defineApp({}, { tools: router({ read, peek, write, breaks, guarded }) });
`;

const Deployed = Schema.Struct({ app: Schema.Struct({ id: Schema.String }) });
const Release = Schema.Struct({ version: Schema.String });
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
type Page = typeof Page.Type;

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
  const deployed = yield* answer(
    HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post("/v1/apps/deploy"), {
      owner: "local",
      name: "Ledger",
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
    }),
  );
  if (deployed.status !== 200)
    return yield* Effect.die(new Error(`deploying Ledger answered ${deployed.status}`));
  yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Deployed))(deployed.text).pipe(
    Effect.orDie,
  );
  const mcp = yield* host.mcp;
  const call = (tool: string, input: object) =>
    mcp
      .callTool("call", { calls: [{ path: `tools.ledger.${tool}`, input }] })
      .pipe(Effect.ignore);
  yield* call("read", {});
  yield* call("peek", { entry: 1 });
  yield* call("write", { note: "rent" });
  yield* call("breaks", {});
  yield* call("guarded", {});
  yield* call("missing", {});
  const list = (query: string) =>
    answer(HttpClientRequest.get(`/dashboard/api/tool-calls${query}`));
  const page = (query: string) =>
    list(query).pipe(
      Effect.flatMap(({ status, text }) => {
        expect({ query, status, text }).toEqual({ query, status: 200, text });
        return Schema.decodeUnknownEffect(Schema.fromJsonString(Page))(text);
      }),
      Effect.orDie,
    );
  const all = yield* page("");
  return { list, page, all };
});

const tools = (page: Page) => page.items.map((item) => item.tool).sort();
const kinds = (page: Page) => [...new Set(page.items.map((item) => item.kind))].sort();

tests(declarations, {
  "ac2-kind-lists-only-that-kind": () =>
    Effect.gen(function* () {
      const { page, all } = yield* setup;
      expect(tools(all)).toEqual(
        expect.arrayContaining(["breaks", "guarded", "peek", "read", "write"]),
      );
      const mutations = yield* page("?kind=mutation");
      expect(kinds(mutations)).toEqual(["mutation"]);
      expect(tools(mutations)).toEqual(["breaks", "guarded", "write"]);
      expect(mutations.total).toBe(3);
      const byTool = Object.fromEntries(mutations.items.map((item) => [item.tool, item.status]));
      expect(byTool).toEqual({
        write: "succeeded",
        breaks: "failed",
        guarded: "awaiting-approval",
      });
      const queries = yield* page("?kind=query");
      expect(kinds(queries)).toEqual(["query"]);
      expect(tools(queries)).toEqual(["peek", "read"]);
      expect(queries.total).toBe(2);
      const unknown = all.items.filter((item) => item.kind === null).map((item) => item.id);
      for (const id of unknown) {
        expect(mutations.items.map((item) => item.id)).not.toContain(id);
        expect(queries.items.map((item) => item.id)).not.toContain(id);
      }
    }),
  "ac4-kind-combines-and-pages": () =>
    Effect.gen(function* () {
      const { page } = yield* setup;
      const ran = yield* page("?kind=mutation&status=succeeded");
      expect(tools(ran)).toEqual(["write"]);
      expect(ran.total).toBe(1);
      const failedQueries = yield* page("?kind=query&status=failed");
      expect(failedQueries.items).toEqual([]);
      expect(failedQueries.total).toBe(0);
      const searched = yield* page("?kind=query&search=pee");
      expect(tools(searched)).toEqual(["peek"]);
      const pageOf = (cursor: string | undefined) =>
        page(
          `?kind=mutation&limit=1${cursor === undefined ? "" : `&cursor=${encodeURIComponent(cursor)}`}`,
        );
      const firstPage = yield* pageOf(undefined);
      const secondPage = yield* pageOf(firstPage.next);
      const thirdPage = yield* pageOf(secondPage.next);
      const pages = [firstPage, secondPage, thirdPage];
      expect(pages.map((each) => each.total)).toEqual([3, 3, 3]);
      expect(pages.flatMap((each) => each.items.map((item) => item.kind))).toEqual([
        "mutation",
        "mutation",
        "mutation",
      ]);
      expect(pages.flatMap((each) => tools(each)).sort()).toEqual(["breaks", "guarded", "write"]);
      expect(thirdPage.next).toBeUndefined();
    }),
  "ac5-other-kind-refused": () =>
    Effect.gen(function* () {
      const { list } = yield* setup;
      for (const refused of ["destructive", "Mutation", "queries"])
        expect({ kind: refused, status: (yield* list(`?kind=${refused}`)).status }).toEqual({
          kind: refused,
          status: 400,
        });
    }),
  "ac6-reference-ignores-kind": () =>
    Effect.gen(function* () {
      const { page, all } = yield* setup;
      const read = all.items.find((item) => item.tool === "read");
      expect(read?.kind).toBe("query");
      const id = read?.id ?? "";
      const hidden = yield* page("?kind=mutation");
      expect(hidden.items.map((item) => item.id)).not.toContain(id);
      const found = yield* page(`?kind=mutation&search=${encodeURIComponent(id)}`);
      expect(found.items.map((item) => item.id)).toEqual([id]);
    }),
});
