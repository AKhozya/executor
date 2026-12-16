import { expect } from "@effect/vitest";
import { localHost, tests } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./tool-call-kind.verifies.ts";

const board = `import { defineApp, mutation, object, query, router } from "apps";
import { always } from "apps/operations/approval";

const look = query({ description: "Look at the board", input: object({}) }, async () => ({ pins: 0 }));
const look_closely = query({ description: "Look closer than the board allows", input: object({}) }, async () => {
  throw new Error("The board is covered.");
});
const pin = mutation({ description: "Pin a card", input: object({}) }, async () => ({ pinned: true }));
const pin_twice = mutation({ description: "Pin a card that is already pinned", input: object({}) }, async () => {
  throw new Error("The card is already pinned.");
});
const clear = mutation(
  { description: "Clear the board", input: object({}), approval: always() },
  async () => ({ cleared: true }),
);

export default defineApp({}, { tools: router({ look, look_closely, pin, pin_twice, clear }) });
`;

const Deployed = Schema.Struct({ app: Schema.Struct({ id: Schema.String }) });
const Release = Schema.Struct({ version: Schema.String });
const Paused = Schema.Struct({
  status: Schema.Literal("approval-required"),
  requestId: Schema.String,
});
const Page = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      app: Schema.Struct({ name: Schema.NullOr(Schema.String) }),
      tool: Schema.NullOr(Schema.String),
      kind: Schema.NullOr(Schema.String),
      status: Schema.String,
    }),
  ),
  next: Schema.optional(Schema.String),
  total: Schema.Int,
});

const Refused = Schema.Struct({
  _tag: Schema.optional(Schema.String),
  part: Schema.optional(Schema.String),
  issues: Schema.optional(Schema.Array(Schema.Struct({ path: Schema.String }))),
  recovery: Schema.optional(Schema.Unknown),
});

const json = <A>(schema: Schema.Decoder<A>, text: string) =>
  Schema.decodeUnknownSync(schema)(JSON.parse(text));

const activity = Effect.gen(function* () {
  const host = yield* localHost;
  const client = yield* host.http();
  const send = (request: HttpClientRequest.HttpClientRequest) =>
    client.execute(request).pipe(
      Effect.flatMap((response) =>
        Effect.map(response.text, (text) => ({ status: response.status, text })),
      ),
      Effect.scoped,
      Effect.orDie,
    );
  const post = (path: string, body: unknown) =>
    send(HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(path), body));
  const { version } = json(
    Release,
    (yield* send(HttpClientRequest.get("/api/framework/release"))).text,
  );
  const deploy = (name: string) =>
    post("/v1/apps/deploy", {
      owner: "local",
      name,
      files: [
        { path: "index.ts", content: board },
        {
          path: "package.json",
          content: JSON.stringify({
            name: "board",
            private: true,
            type: "module",
            dependencies: { apps: version },
          }),
        },
      ],
    }).pipe(
      Effect.flatMap(({ status, text }) =>
        status === 200
          ? Effect.succeed(json(Deployed, text).app.id)
          : Effect.die(new Error(`deploying ${name} answered ${status}: ${text}`)),
      ),
    );
  const callASecondLater = (app: string, tool: string) =>
    host.clock
      .advance("1 second")
      .pipe(Effect.andThen(post("/v1/tools/call", { app, tool, input: {} })));
  const ask = (app: string) =>
    callASecondLater(app, "clear").pipe(Effect.map(({ text }) => json(Paused, text).requestId));
  const decline = (requestId: string) =>
    post("/v1/tools/resume", { requestId, response: { action: "decline" } });
  const read = (query: Readonly<Record<string, string>>) =>
    send(HttpClientRequest.get(`/dashboard/api/tool-calls?${new URLSearchParams(query)}`));
  const list = (query: Readonly<Record<string, string>>) =>
    read(query).pipe(
      Effect.flatMap(({ status, text }) =>
        status === 200
          ? Effect.succeed(json(Page, text))
          : Effect.die(new Error(`listing tool calls answered ${status}: ${text}`)),
      ),
    );
  return { host, deploy, call: callASecondLater, ask, decline, read, list };
});

type Listed = typeof Page.Type;
const toolsOf = (page: Listed) => page.items.map((item) => item.tool);
const summary = (page: Listed) => ({ tools: toolsOf(page), total: page.total });

tests(declarations, {
  "changes-in-every-status": () =>
    Effect.gen(function* () {
      const { host, deploy, call, ask, decline, list } = yield* activity;
      const app = yield* deploy("Board");
      yield* ask(app);
      yield* host.clock.advance("15 minutes");
      yield* call(app, "look");
      yield* call(app, "look_closely");
      yield* call(app, "pin");
      yield* call(app, "pin_twice");
      yield* decline(yield* ask(app));
      yield* ask(app);
      yield* call(app, "no_such_tool");
      const changes = yield* list({ kind: "mutation" });
      expect(changes.items.map(({ tool, kind, status }) => ({ tool, kind, status }))).toEqual([
        { tool: "clear", kind: "mutation", status: "awaiting-approval" },
        { tool: "clear", kind: "mutation", status: "denied" },
        { tool: "pin_twice", kind: "mutation", status: "failed" },
        { tool: "pin", kind: "mutation", status: "succeeded" },
        { tool: "clear", kind: "mutation", status: "expired" },
      ]);
      expect(changes.total).toBe(5);
    }),
  "reads-without-unknown-kinds": () =>
    Effect.gen(function* () {
      const { deploy, call, list } = yield* activity;
      const app = yield* deploy("Board");
      yield* call(app, "look");
      yield* call(app, "pin");
      yield* call(app, "no_such_tool");
      yield* call(app, "look_closely");
      const reads = yield* list({ kind: "query" });
      expect(reads.items.map(({ tool, kind, status }) => ({ tool, kind, status }))).toEqual([
        { tool: "look_closely", kind: "query", status: "failed" },
        { tool: "look", kind: "query", status: "succeeded" },
      ]);
      expect(reads.total).toBe(2);
      expect(summary(yield* list({ kind: "mutation" }))).toEqual({ tools: ["pin"], total: 1 });
      const all = yield* list({});
      expect(all.items.map((item) => item.kind)).toEqual(["query", null, "mutation", "query"]);
    }),
  "combines-with-other-filters": () =>
    Effect.gen(function* () {
      const { deploy, call, list } = yield* activity;
      const office = yield* deploy("Office");
      const garden = yield* deploy("Garden");
      for (const app of [office, garden])
        for (const tool of ["look", "look_closely", "pin", "pin_twice"]) yield* call(app, tool);
      const inGarden = yield* list({ kind: "mutation", app: garden });
      expect(inGarden.items.map(({ app, tool }) => [app.name, tool])).toEqual([
        ["Garden", "pin_twice"],
        ["Garden", "pin"],
      ]);
      expect(inGarden.total).toBe(2);
      const failed = yield* list({ kind: "query", status: "failed" });
      expect(failed.items.map(({ app, tool }) => [app.name, tool])).toEqual([
        ["Garden", "look_closely"],
        ["Office", "look_closely"],
      ]);
      expect(failed.total).toBe(2);
      expect(summary(yield* list({ kind: "mutation", search: "office" }))).toEqual({
        tools: ["pin_twice", "pin"],
        total: 2,
      });
      expect(summary(yield* list({ kind: "mutation", app: garden, status: "succeeded" }))).toEqual({
        tools: ["pin"],
        total: 1,
      });
      expect(summary(yield* list({ kind: "query", tool: "pin" }))).toEqual({ tools: [], total: 0 });
    }),
  "pages-through-one-kind": () =>
    Effect.gen(function* () {
      const { deploy, call, list } = yield* activity;
      const app = yield* deploy("Board");
      for (const tool of ["pin", "look", "pin_twice", "look", "pin", "look", "pin_twice", "look"])
        yield* call(app, tool);
      const first = yield* list({ kind: "mutation", limit: "3" });
      expect(summary(first)).toEqual({ tools: ["pin_twice", "pin", "pin_twice"], total: 4 });
      expect(first.next).toBeTypeOf("string");
      const second = yield* list({ kind: "mutation", limit: "3", cursor: first.next ?? "" });
      expect(summary(second)).toEqual({ tools: ["pin"], total: 4 });
      expect(second.next).toBeUndefined();
      expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(4);
    }),
  "reference-ignores-kind": () =>
    Effect.gen(function* () {
      const { deploy, call, list } = yield* activity;
      const app = yield* deploy("Board");
      yield* call(app, "pin");
      yield* call(app, "look");
      const pinned = (yield* list({})).items.find((item) => item.tool === "pin");
      expect(summary(yield* list({ kind: "query" }))).toEqual({ tools: ["look"], total: 1 });
      const found = yield* list({ kind: "query", search: pinned?.id ?? "" });
      expect(found.items.map((item) => item.id)).toEqual([pinned?.id]);
      expect(found.total).toBe(1);
    }),
  "lists-and-counts-one-kind": () =>
    Effect.gen(function* () {
      const { deploy, call, list } = yield* activity;
      const app = yield* deploy("Board");
      for (const tool of ["pin", "look", "look", "no_such_tool"]) yield* call(app, tool);
      const kinds = (page: Listed) => ({
        kinds: page.items.map((item) => item.kind),
        total: page.total,
      });
      expect(kinds(yield* list({ kind: "query" }))).toEqual({
        kinds: ["query", "query"],
        total: 2,
      });
      expect(kinds(yield* list({ kind: "mutation" }))).toEqual({ kinds: ["mutation"], total: 1 });
      expect(kinds(yield* list({}))).toEqual({
        kinds: [null, "query", "query", "mutation"],
        total: 4,
      });
    }),
  "refuses-other-kinds": () =>
    Effect.gen(function* () {
      const { read } = yield* activity;
      const refusal = (answer: { readonly status: number; readonly text: string }) => {
        const body = json(Refused, answer.text);
        return {
          status: answer.status,
          tag: body._tag,
          part: body.part,
          paths: body.issues?.map((issue) => issue.path),
          recovery: body.recovery,
        };
      };
      const unrecognized = refusal(yield* read({ status: "destructive" }));
      for (const kind of ["destructive", "Mutation", "query,mutation", ""])
        expect({ kind, ...refusal(yield* read({ kind })) }).toEqual({
          kind,
          ...unrecognized,
          paths: ["$.kind"],
        });
      expect(unrecognized).toMatchObject({ status: 400, tag: "RequestInvalid", part: "query" });
    }),
});
