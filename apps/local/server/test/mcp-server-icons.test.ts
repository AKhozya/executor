import { expect } from "@effect/vitest";
import { fixedAnswer, localHost, startFixedServer, tests } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import declarations from "./mcp-server-icons.verifies.ts";

const AppRecord = Schema.Record(Schema.String, Schema.Unknown);
const Request = Schema.Struct({
  id: Schema.optional(Schema.Union([Schema.Number, Schema.String])),
  method: Schema.String,
  params: Schema.optional(Schema.Struct({ protocolVersion: Schema.optional(Schema.String) })),
});
const Framework = Schema.Struct({ version: Schema.String });
const decodeRequest = Schema.decodeUnknownSync(Request);

const svg = (color: string) =>
  `data:image/svg+xml;base64,${btoa(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="${color}"/></svg>`,
  )}`;

const sized = (name: string, characters: number) => {
  const start = `https://icons.example/${name}/`;
  return { src: `${start}${"a".repeat(characters - start.length)}` };
};

const mcpServer = Effect.gen(function* () {
  const server = yield* startFixedServer({}, { name: "mcp", recordBodies: true });
  const answerTo = (icons: unknown) => {
    // oxlint-disable-next-line executor/no-manual-effect-runtime-in-tests -- JSON.stringify's toJSON callback is synchronous
    const sent = Effect.runSync(server.exchanges).at(-1)?.requestBody;
    const { id, method, params } = decodeRequest(sent);
    if (id === undefined) return {};
    if (method === "initialize")
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: {
            name: "icons",
            version: "1.0.0",
            ...(icons === undefined ? {} : { icons }),
          },
        },
      };
    if (method === "tools/list")
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: [
            {
              name: "ping",
              description: "Answer a ping",
              inputSchema: { type: "object", properties: {} },
            },
          ],
        },
      };
    return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
  };
  return {
    publish: (path: string, icons: unknown) =>
      server.answer(path, { toJSON: () => answerTo(icons) }),
    stop: (path: string) => server.answer(path, fixedAnswer(503, { error: "unavailable" })),
    url: (path: string) => `${server.url}${path}`,
    requests: server.requested,
  };
});

const setup = Effect.gen(function* () {
  const host = yield* localHost;
  const client = yield* host.http();
  const server = yield* mcpServer;
  const send = (request: HttpClientRequest.HttpClientRequest) =>
    client.execute(request).pipe(
      Effect.flatMap((response) =>
        response.text.pipe(
          Effect.map((text) => ({
            status: response.status,
            body: JSON.parse(text === "" ? "null" : text) as unknown,
          })),
        ),
      ),
      Effect.scoped,
    );
  const post = (path: string, body: unknown) =>
    send(HttpClientRequest.bodyJsonUnsafe(HttpClientRequest.post(path), body));
  const get = (path: string) => send(HttpClientRequest.get(path));
  const record = (answer: { readonly status: number; readonly body: unknown }) => {
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return Schema.decodeUnknownSync(AppRecord)(answer.body);
  };
  const app = (id: string) => get(`/v1/apps/${id}`).pipe(Effect.map(record));
  const importApp = (name: string, path: string) =>
    post("/dashboard/api/apps/import", {
      source: { kind: "mcp", name, url: server.url(path) },
    }).pipe(Effect.map((answer) => String(record(answer).id)));
  const imported = (name: string, path: string, icons: unknown) =>
    server.publish(path, icons).pipe(Effect.andThen(importApp(name, path)), Effect.flatMap(app));
  const readTools = (id: string) => get(`/v1/tools?app=${id}`);
  return { server, post, get, record, app, imported, readTools };
});

tests(declarations, {
  "imported-app-carries-icons": () =>
    Effect.gen(function* () {
      const { post, get, record, app, imported } = yield* setup;
      const icons = [
        { src: svg("white"), mimeType: "image/svg+xml", sizes: ["any"], theme: "dark" },
        { src: "https://icons.example/light.png", sizes: ["48x48", "96x96"], theme: "light" },
        { src: svg("gray") },
      ];
      const added = yield* imported("Icons", "/mcp", icons);
      expect(added.serverIcons).toEqual(icons);
      expect(added.requirements).not.toHaveProperty("icons");

      const { version } = Schema.decodeUnknownSync(Framework)(
        (yield* get("/api/framework/release")).body,
      );
      const written = record(
        yield* post("/v1/apps", {
          owner: "local",
          name: "Written",
          files: [
            {
              path: "index.ts",
              content: `import { defineApp, router } from "apps";\nexport default defineApp({}, { tools: router({}) });\n`,
            },
            {
              path: "package.json",
              content: JSON.stringify({
                name: "written",
                type: "module",
                dependencies: { apps: version },
              }),
            },
          ],
        }),
      );
      const copied = record(
        yield* post("/v1/apps/copies", { owner: "local", from: added.id, name: "Icons copy" }),
      );
      const listed = Schema.decodeUnknownSync(Schema.Array(AppRecord))(
        (yield* get("/v1/apps")).body,
      );
      expect(listed.find((entry) => entry.id === added.id)?.serverIcons).toEqual(icons);
      for (const other of [written, copied]) {
        expect(listed.map((entry) => entry.id)).toContain(other.id);
        expect(listed.find((entry) => entry.id === other.id)).not.toHaveProperty("serverIcons");
        expect(yield* app(String(other.id))).not.toHaveProperty("serverIcons");
      }
    }),
  "skips-unusable-icons": () =>
    Effect.gen(function* () {
      const { imported } = yield* setup;
      const png = { src: "data:image/png;base64,iVBORw0KGgo=", mimeType: "image/png" };
      const webp = { src: "data:image/webp;base64,UklGRg==" };
      const jpeg = { src: "data:image/jpeg;base64,/9j/4A==" };
      const unusable = [
        { src: "http://icons.example/plain.png" },
        { src: "javascript:alert(1)" },
        { src: "data:image/gif;base64,R0lGODlh" },
        { src: "data:image/svg+xml,<svg/>" },
        { src: "data:text/html;base64,PGI+" },
        { src: "/icon.png" },
        { src: 7 },
        { mimeType: "image/png" },
        { src: svg("red"), theme: "sepia" },
        "https://icons.example/text.png",
        null,
      ];
      const mixed = yield* imported("Mixed", "/mixed", [
        ...unusable,
        png,
        ...unusable,
        webp,
        jpeg,
        { src: svg("green") },
      ]);
      expect(mixed.serverIcons).toEqual([png, webp, jpeg, { src: svg("green") }]);
      const none = yield* imported("None", "/none", unusable);
      expect(none).not.toHaveProperty("serverIcons");
      const malformed = yield* imported("Malformed", "/malformed", { src: svg("green") });
      expect(malformed).not.toHaveProperty("serverIcons");
      const silent = yield* imported("Silent", "/silent", undefined);
      expect(silent).not.toHaveProperty("serverIcons");
    }),
  "keeps-icons-within-limits": () =>
    Effect.gen(function* () {
      const { imported } = yield* setup;
      const many = Array.from({ length: 10 }, (_, index) => ({
        src: `https://icons.example/${index}.png`,
      }));
      const counted = yield* imported("Many", "/many", many);
      expect(counted.serverIcons).toEqual(many.slice(0, 8));

      const large = sized("large", 20_000);
      const small = sized("small", 200);
      const mixed = yield* imported("Large", "/large", [
        sized("huge", 40_000),
        large,
        sized("over", 20_000),
        small,
      ]);
      expect(mixed.serverIcons).toEqual([large, small]);

      const wrapper = JSON.stringify([{ src: "" }]).length;
      const whole = sized("whole", 32_768 - wrapper);
      expect(JSON.stringify([whole])).toHaveLength(32_768);
      const exact = yield* imported("Exact", "/exact", [
        sized("one-over", 32_769 - wrapper),
        whole,
      ]);
      expect(exact.serverIcons).toEqual([whole]);
    }),
  "follows-the-server": () =>
    Effect.gen(function* () {
      const { server, app, imported, readTools } = yield* setup;
      const first = [{ src: svg("blue") }];
      const second = [{ src: svg("orange"), theme: "light" }, { src: svg("purple") }];

      const changing = String((yield* imported("Changing", "/changing", first)).id);
      yield* server.publish("/changing", second);
      const read = yield* readTools(changing);
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      expect((yield* app(changing)).serverIcons).toEqual(second);

      const asked = (yield* server.requests).length;
      yield* app(changing);
      expect((yield* server.requests).length).toBe(asked);

      const unreachable = yield* imported("Unreachable", "/unreachable", first);
      expect(unreachable.serverIcons).toEqual(first);
      yield* server.stop("/unreachable");
      const failed = yield* readTools(String(unreachable.id));
      expect(failed.status).not.toBe(200);
      expect((yield* app(String(unreachable.id))).serverIcons).toEqual(first);

      const emptied = yield* imported("Emptied", "/emptied", first);
      expect(emptied.serverIcons).toEqual(first);
      yield* server.publish("/emptied", undefined);
      expect((yield* readTools(String(emptied.id))).status).toBe(200);
      expect(yield* app(String(emptied.id))).not.toHaveProperty("serverIcons");
    }),
});
