import { expect } from "@effect/vitest";
import { localHost, tests } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./activity-kind.verifies.ts";

const notebook = `import { defineApp, mutation, object, query, router } from "apps";
import { always } from "apps/operations/approval";

const read_note = query({ description: "Read the note", input: object({}) }, async () => ({ note: "Milk" }));
const write_note = mutation({ description: "Write the note", input: object({}) }, async () => ({ saved: true }));
const tear_note = mutation({ description: "Tear the note", input: object({}) }, async () => {
  throw new Error("The paper is too thick.");
});
const erase_note = mutation(
  { description: "Erase the note", input: object({}), approval: always() },
  async () => ({ erased: true }),
);

export default defineApp({}, { tools: router({ read_note, write_note, tear_note, erase_note }) });
`;

const Release = Schema.Struct({ version: Schema.String });
const Deployed = Schema.Struct({ app: Schema.Struct({ id: Schema.String }) });
const Pending = Schema.Struct({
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
    }),
  ),
  next: Schema.optional(Schema.String),
  total: Schema.Number,
});
type Page = typeof Page.Type;

const decoded = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, text: string) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(text).pipe(Effect.orDie);

const notebookHost = Effect.gen(function* () {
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
  const post = (path: string, body: unknown) =>
    answer(HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(path), body));
  const accepted = (path: string, body: unknown) =>
    post(path, body).pipe(
      Effect.tap(({ status, text }) =>
        status === 200
          ? Effect.void
          : Effect.die(new Error(`POST ${path} answered ${status}: ${text}`)),
      ),
    );
  const release = yield* answer(HttpClientRequest.get("/api/framework/release"));
  const { version } = yield* decoded(Release, release.text);
  const deployed = yield* accepted("/v1/apps/deploy", {
    owner: "local",
    name: "Notebook",
    files: [
      { path: "index.ts", content: notebook },
      {
        path: "package.json",
        content: JSON.stringify({
          name: "notebook",
          private: true,
          type: "module",
          dependencies: { apps: version },
        }),
      },
    ],
  });
  const { app } = yield* decoded(Deployed, deployed.text);
  const call = (tool: string, kind?: "query" | "mutation") =>
    post("/v1/tools/call", {
      app: app.id,
      tool,
      input: {},
      ...(kind === undefined ? {} : { kind }),
    });
  return {
    clock: host.clock,
    read: call("read_note", "query"),
    write: call("write_note", "mutation"),
    tear: call("tear_note", "mutation"),
    callMissingTool: call("no_such_tool"),
    askToErase: call("erase_note", "mutation").pipe(
      Effect.flatMap(({ text }) => decoded(Pending, text)),
    ),
    decline: (requestId: string) =>
      accepted("/v1/tools/resume", { requestId, response: { action: "decline" } }),
    list: (query: Readonly<Record<string, string>>) =>
      answer(
        HttpClientRequest.get("/dashboard/api/tool-calls").pipe(
          HttpClientRequest.setUrlParams(query),
        ),
      ).pipe(
        Effect.tap(({ status, text }) =>
          status === 200
            ? Effect.void
            : Effect.die(new Error(`listing the calls answered ${status}: ${text}`)),
        ),
        Effect.flatMap(({ text }) => decoded(Page, text)),
      ),
  };
});

const shown = (page: Page) =>
  page.items.map((item) => `${item.tool ?? "unknown tool"} ${item.status}`).toSorted();

tests(declarations, {
  "writes-and-reads-apart": () =>
    Effect.gen(function* () {
      const host = yield* notebookHost;
      yield* host.askToErase;
      yield* host.clock.advance("16 minutes");
      yield* host.read;
      yield* host.write;
      yield* host.tear;
      const declined = yield* host.askToErase;
      yield* host.decline(declined.requestId);
      yield* host.askToErase;

      const writes = yield* host.list({ kind: "mutation" });
      expect(shown(writes)).toEqual([
        "erase_note awaiting-approval",
        "erase_note denied",
        "erase_note expired",
        "tear_note failed",
        "write_note succeeded",
      ]);
      expect(writes.items.every((item) => item.kind === "mutation")).toBe(true);
      expect(writes.total).toBe(5);

      const reads = yield* host.list({ kind: "query" });
      expect(shown(reads)).toEqual(["read_note succeeded"]);
      expect(reads.items.every((item) => item.kind === "query")).toBe(true);
      expect(reads.total).toBe(1);
    }),
  "unsaved-kind-only-unfiltered": () =>
    Effect.gen(function* () {
      const host = yield* notebookHost;
      yield* host.read;
      yield* host.write;
      yield* host.callMissingTool;

      const every = yield* host.list({});
      expect(every.items.map((item) => item.kind)).toContain(null);
      expect(every.total).toBe(3);
      expect(shown(yield* host.list({ kind: "query" }))).toEqual(["read_note succeeded"]);
      expect(shown(yield* host.list({ kind: "mutation" }))).toEqual(["write_note succeeded"]);
    }),
  "combines-with-other-filters": () =>
    Effect.gen(function* () {
      const host = yield* notebookHost;
      yield* host.read;
      yield* host.write;
      const declined = yield* host.askToErase;
      yield* host.decline(declined.requestId);

      const completed = yield* host.list({ kind: "mutation", status: "succeeded" });
      expect(shown(completed)).toEqual(["write_note succeeded"]);
      expect(completed.total).toBe(1);

      const found = yield* host.list({ kind: "mutation", search: "note" });
      expect(shown(found)).toEqual(["erase_note denied", "write_note succeeded"]);
      expect(found.total).toBe(2);

      const searched = yield* host.list({ kind: "mutation", search: "erase" });
      expect(shown(searched)).toEqual(["erase_note denied"]);
      expect(searched.total).toBe(1);

      const none = yield* host.list({ kind: "query", status: "denied" });
      expect(none.items).toEqual([]);
      expect(none.total).toBe(0);
    }),
  "pages-within-the-kind": () =>
    Effect.gen(function* () {
      const host = yield* notebookHost;
      const writeThenRead = host.write.pipe(
        Effect.andThen(host.clock.advance("1 second")),
        Effect.andThen(host.read),
        Effect.andThen(host.clock.advance("1 second")),
      );
      yield* writeThenRead;
      yield* writeThenRead;
      yield* writeThenRead;

      const first = yield* host.list({ kind: "mutation", limit: "2" });
      expect(shown(first)).toEqual(["write_note succeeded", "write_note succeeded"]);
      expect(first.total).toBe(3);
      expect(first.next).toBeDefined();

      const second = yield* host.list({
        kind: "mutation",
        limit: "2",
        cursor: first.next ?? "",
      });
      expect(shown(second)).toEqual(["write_note succeeded"]);
      expect(second.total).toBe(3);
      expect(second.next).toBeUndefined();
      expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(3);
    }),
  "reference-ignores-the-kind": () =>
    Effect.gen(function* () {
      const host = yield* notebookHost;
      yield* host.read;
      yield* host.write;
      const every = yield* host.list({});
      const write = every.items.find((item) => item.tool === "write_note");

      expect(shown(yield* host.list({ kind: "query" }))).toEqual(["read_note succeeded"]);
      const found = yield* host.list({ kind: "query", search: write?.id ?? "" });
      expect(found.items.map((item) => item.id)).toEqual([write?.id]);
      expect(found.total).toBe(1);
    }),
});
