import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect } from "@effect/vitest";
import type { BrowserDriver, CliDriver, LocalInstance } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { readSource, writeSnapshot } from "../src/implementation/app-fixtures.ts";
import { journey } from "../src/implementation/harness.ts";
import {
  account,
  changed,
  order,
  sharedAccount,
  shown,
  signIn,
  themes,
  unusable,
} from "../src/journeys/mcp-server-icons.ts";
import { callRow } from "./support/hosted-pages.ts";
import { openMcpServerForm, submitMcpServer } from "./support/mcp-server.ts";
import { nameAccount } from "./support/oauth.ts";

type Web = Pick<BrowserDriver, "act" | "read">;
type Page = BrowserDriver["page"];
type Place = (page: Page) => ReturnType<Page["locator"]>;

const svg = (color: string) =>
  `data:image/svg+xml;base64,${btoa(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>`,
  )}`;

const light = { src: svg("gold"), mimeType: "image/svg+xml", theme: "light" };
const dark = { src: svg("navy"), mimeType: "image/svg+xml", theme: "dark" };
const plain = { src: svg("teal"), mimeType: "image/svg+xml" };
const unloadable = { src: "data:image/png;base64,AAAA", mimeType: "image/png" };

type Access = "open" | "tools-need-token" | "needs-token" | "unavailable";

interface Published {
  readonly icons: ReadonlyArray<unknown> | undefined;
  readonly access: Access;
}

const Message = Schema.Struct({
  id: Schema.optional(Schema.Union([Schema.Number, Schema.String])),
  method: Schema.String,
  params: Schema.optional(Schema.Struct({ protocolVersion: Schema.optional(Schema.String) })),
});
const decodeMessage = Schema.decodeUnknownSync(Schema.fromJsonString(Message));

const resultOf = (message: typeof Message.Type, icons: Published["icons"]) => {
  if (message.method === "initialize")
    return {
      protocolVersion: message.params?.protocolVersion ?? "2025-11-25",
      capabilities: { tools: {} },
      serverInfo: { name: "repos", version: "1.0.0", ...(icons === undefined ? {} : { icons }) },
    };
  if (message.method === "tools/list")
    return {
      tools: [
        {
          name: "ping",
          description: "Answer a ping",
          inputSchema: { type: "object", properties: {} },
        },
      ],
    };
  if (message.method === "tools/call") return { content: [{ type: "text", text: "pong" }] };
  return undefined;
};

const startMcpServer = (signInAt?: string) =>
  Effect.gen(function* () {
    const published = new Map<string, Published>();
    const server = yield* Effect.acquireRelease(
      Effect.callback<ReturnType<typeof createServer>>((resume) => {
        const opened = createServer((request, response) => {
          const origin = `http://${request.headers.host}`;
          const path = new URL(request.url ?? "/", origin).pathname;
          const answer = (status: number, body?: unknown) => {
            response.writeHead(status, { "content-type": "application/json" });
            response.end(body === undefined ? undefined : JSON.stringify(body));
          };
          const resource = /^\/\.well-known\/oauth-protected-resource(\/.+)$/u.exec(path)?.[1];
          if (resource !== undefined && signInAt !== undefined && published.has(resource))
            return answer(200, {
              resource: `${origin}${resource}`,
              authorization_servers: [signInAt],
            });
          const at = published.get(path);
          if (at === undefined) return answer(404, { error: "not found" });
          if (request.method !== "POST") return answer(405, { error: "method not allowed" });
          const chunks: Array<Buffer> = [];
          request.on("data", (chunk: Buffer) => chunks.push(chunk));
          request.on("end", () => {
            const message = decodeMessage(Buffer.concat(chunks).toString("utf8"));
            if (at.access === "unavailable") return answer(503, { error: "unavailable" });
            const protectedHere =
              at.access === "needs-token" ||
              (at.access === "tools-need-token" && message.method.startsWith("tools/"));
            if (protectedHere && request.headers.authorization === undefined) {
              response.setHeader(
                "www-authenticate",
                `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${path}"`,
              );
              return answer(401, { error: "unauthorized" });
            }
            if (message.id === undefined) return answer(202);
            const result = resultOf(message, at.icons);
            answer(200, {
              jsonrpc: "2.0",
              id: message.id,
              ...(result === undefined
                ? { error: { code: -32601, message: "Method not found" } }
                : { result }),
            });
          });
        });
        opened.listen(0, "127.0.0.1", () => resume(Effect.succeed(opened)));
      }),
      (opened) =>
        Effect.callback<void>((resume) => {
          opened.closeAllConnections();
          opened.close(() => resume(Effect.void));
        }),
    );
    const { port } = server.address() as AddressInfo;
    return {
      publish: (path: string, icons: Published["icons"], access: Access = "open") =>
        Effect.sync(() => {
          published.set(path, { icons, access });
          return `http://127.0.0.1:${port}${path}`;
        }),
    };
  });

const Created = Schema.Struct({ id: Schema.String });
const Accounts = Schema.Array(
  Schema.Struct({ id: Schema.String, label: Schema.optional(Schema.String) }),
);

const request = (
  local: LocalInstance,
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  body?: unknown,
) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const base = HttpClientRequest.make(method)(`${local.url}${path}`).pipe(
      HttpClientRequest.bearerToken(yield* local.apiKey),
    );
    const response = yield* client.execute(
      body === undefined ? base : HttpClientRequest.bodyJsonUnsafe(base, body),
    );
    const text = yield* response.text;
    expect(response.status, `${method} ${path} answered ${text}`).toBe(200);
    return text;
  }).pipe(Effect.scoped);

const importApp = (local: LocalInstance, name: string, url: string) =>
  request(local, "POST", "/dashboard/api/apps/import", { source: { kind: "mcp", name, url } }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Created))),
    Effect.map((created) => created.id),
  );

const visible = "img:not([hidden])";

const pictureAt = (web: Web, step: string, place: Place) =>
  web.read(step, (page) =>
    place(page)
      .locator(visible)
      .evaluateAll((images) =>
        Promise.all(
          images.map(async (image) => {
            if (!(image instanceof HTMLImageElement)) return "";
            await image.decode().catch(() => undefined);
            return image.currentSrc;
          }),
        ),
      ),
  );

const showsIcon = (web: Web, where: string, place: Place, icon: { readonly src: string }) =>
  pictureAt(web, `see the picture ${where}`, place).pipe(
    Effect.map((pictures) => expect(pictures, `the picture ${where}`).toEqual([icon.src])),
  );

const showsUsualPicture = (web: Web, where: string, place: Place) =>
  Effect.gen(function* () {
    yield* web.act(`see no icon that failed ${where}`, (page) =>
      place(page).locator(`img[src="${unloadable.src}"]`).waitFor({ state: "detached" }),
    );
    const pictures = yield* pictureAt(web, `see the usual picture ${where}`, place);
    expect(pictures, `the picture ${where}`).toEqual([]);
  });

const card =
  (name: string): Place =>
  (page) =>
    page.getByRole("link", { name: new RegExp(`^Open ${name}(?:,|$)`, "u") });

const appHeader: Place = (page) =>
  page.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) });

const openApps = (web: Web, local: LocalInstance, name: string) =>
  web.act("open the Apps page", async (page) => {
    await page.goto(`${local.origin}/apps`);
    await card(name)(page).waitFor();
  });

const openAccountsTab = (web: Web, local: LocalInstance, app: string) =>
  web.act("open the app's Accounts tab", async (page) => {
    await page.goto(`${local.origin}/apps/${app}?view=accounts`);
    await page.getByRole("button", { name: "Connect new account" }).waitFor();
  });

const accountsToConnect: Place = (page) =>
  page
    .locator("section")
    .filter({ has: page.getByRole("button", { name: "Connect new account" }) })
    .last();

const readTools = (web: Web, local: LocalInstance, app: string) =>
  web.act("open the app's tools and see them listed", async (page) => {
    await page.goto(`${local.origin}/apps/${app}?view=tools`);
    await page.getByRole("button", { name: "ping", exact: true }).waitFor();
  });

const connectDialog: Place = (page) => page.getByRole("dialog", { name: "Connect Repos" });

const openConnectDialog = (web: Web) =>
  web.act("connect a new account", async (page) => {
    await page.getByRole("button", { name: "Connect new account" }).click();
    await connectDialog(page).getByRole("button", { name: "Connect Repos" }).waitFor();
  });

const approve = (web: Web) =>
  web.act("sign in at the server as admin", async (page) => {
    await connectDialog(page).getByRole("button", { name: "Connect Repos" }).click();
    await page.getByRole("button", { name: /admin@localhost/u }).click();
    await page.getByRole("dialog", { name: "Name this account" }).waitFor();
  });

const manageAccount = (page: Page) => page.getByRole("button", { name: "Manage Repos as admin" });

const accountRow: Place = (page) =>
  page.locator(".inventory-row").filter({ has: manageAccount(page) });

const openAccountsPage = (web: Web, local: LocalInstance) =>
  web.act("open the Accounts page", async (page) => {
    await page.goto(`${local.origin}/accounts`);
    await manageAccount(page).waitFor();
  });

const deployWith = (
  cli: CliDriver,
  app: string,
  change: {
    readonly icons?: ReadonlyArray<unknown>;
    readonly files?: Readonly<Record<string, string>>;
  },
) =>
  Effect.gen(function* () {
    const source = yield* readSource(cli, app);
    const files = Object.fromEntries(
      source.files.flatMap((file) =>
        file.content === undefined ? [] : [[file.path, file.content]],
      ),
    );
    const index = files["index.ts"] ?? "";
    const declared =
      change.icons === undefined
        ? index
        : index.replace(
            /defineApp\(\{\s*/u,
            () => `defineApp({ icons: ${JSON.stringify(change.icons)}, `,
          );
    if (change.icons !== undefined) expect(declared).not.toBe(index);
    const directory = yield* writeSnapshot(cli, app, {
      ...files,
      "index.ts": declared,
      ...change.files,
    });
    const deployed = yield* cli.run(["apps", "deploy", "--app", app, "--files", directory]);
    expect(deployed.exitCode, deployed.stderr).toBe(0);
  });

journey(shown, ({ local, cli, web }) =>
  Effect.gen(function* () {
    const server = yield* startMcpServer();
    const url = yield* server.publish("/mcp", [dark, light]);
    yield* web.signIn(yield* local.signInLink);
    yield* openMcpServerForm(web);
    yield* submitMcpServer(web, "Repos", url);
    yield* web.act("see the overview settle", (page) =>
      page.getByRole("status", { name: "Loading overview" }).waitFor({ state: "detached" }),
    );
    yield* web.checkpoint("app");
    yield* showsIcon(web, "on the app's page", appHeader, light);
    const app = yield* web.read("note the app's id", async (page) =>
      new URL(page.url()).pathname.split("/").at(-1),
    );
    yield* openApps(web, local, "Repos");
    yield* web.checkpoint("apps");
    yield* showsIcon(web, "in the Apps list", card("Repos"), light);
    yield* web.act("open the app's delete page", async (page) => {
      await page.goto(`${local.origin}/apps/${app}/delete`);
      await page.getByRole("heading", { name: "Delete app?" }).waitFor();
    });
    yield* web.checkpoint("delete");
    yield* showsIcon(web, "on the delete page", (page) => page.locator(".setup-provider"), light);
    yield* web.act("open New connection", async (page) => {
      await page.goto(`${local.origin}/connections`);
      await page.getByRole("link", { name: "New connection" }).click();
      await page.getByRole("searchbox", { name: "Search apps" }).fill("Repos");
      await page.getByRole("checkbox", { name: /^Executor/u }).waitFor({ state: "detached" });
      await page.getByRole("checkbox", { name: /^Repos/u }).waitFor();
    });
    yield* web.checkpoint("picker");
    yield* showsIcon(
      web,
      "in the connection app picker",
      (page) => page.locator("label").filter({ hasText: "Repos" }),
      light,
    );
    const called = yield* cli.run(["call", "tools.repos.ping", "--input", "{}"]);
    expect(called.rawStdout, called.stderr).toContain("pong");
    yield* web.act("open Activity", async (page) => {
      await page.goto(`${local.origin}/activity`);
      await callRow(page, "ping").waitFor();
    });
    yield* web.checkpoint("activity");
    yield* showsIcon(web, "in Activity", (page) => callRow(page, "ping"), light);
  }),
);

journey(themes, ({ local, web }) =>
  Effect.gen(function* () {
    const server = yield* startMcpServer();
    const apps = [
      { name: "Pair", icons: [dark, light], light, dark },
      { name: "Dawn", icons: [light, plain], light, dark: plain },
      { name: "Dusk", icons: [dark, plain], light: plain, dark },
      { name: "Night", icons: [dark, { ...dark, src: svg("black") }], light: dark, dark },
    ];
    for (const { name, icons } of apps)
      yield* importApp(local, name, yield* server.publish(`/${name}`, icons));
    yield* web.signIn(yield* local.signInLink);
    for (const theme of ["light", "dark"] as const) {
      yield* web.act(`use a ${theme} device setting`, (page) =>
        page.emulateMedia({ colorScheme: theme }),
      );
      yield* openApps(web, local, "Pair");
      yield* web.checkpoint(theme);
      for (const app of apps)
        yield* showsIcon(web, `on ${app.name} under ${theme}`, card(app.name), app[theme]);
    }
  }),
);

journey(unusable, ({ local, web }) =>
  Effect.gen(function* () {
    const server = yield* startMcpServer();
    const unsafe = [
      { src: "http://icons.example/plain.png" },
      { src: "javascript:alert(1)" },
      { src: "data:image/gif;base64,R0lGODlh" },
      null,
    ];
    yield* importApp(local, "Mixed", yield* server.publish("/mixed", [...unsafe, plain]));
    yield* importApp(local, "Unsafe", yield* server.publish("/unsafe", unsafe));
    yield* web.signIn(yield* local.signInLink);
    yield* openApps(web, local, "Mixed");
    yield* showsUsualPicture(web, "on Unsafe", card("Unsafe"));
    yield* web.checkpoint("skipped");
    yield* showsIcon(web, "on Mixed", card("Mixed"), plain);
  }),
);

journey(order, ({ local, cli, web }) =>
  Effect.gen(function* () {
    const server = yield* startMcpServer();
    const url = yield* server.publish("/mcp", [plain]);
    const declared = yield* importApp(local, "Declared", url);
    const shipped = yield* importApp(local, "Shipped", url);
    const faulty = yield* importApp(local, "Faulty", url);
    yield* importApp(local, "Broken", yield* server.publish("/broken", [unloadable]));
    yield* web.signIn(yield* local.signInLink);
    yield* openApps(web, local, "Declared");
    yield* showsUsualPicture(web, "on Broken", card("Broken"));
    yield* web.checkpoint("server");
    for (const name of ["Declared", "Shipped", "Faulty"])
      yield* showsIcon(web, `on ${name}`, card(name), plain);
    const own = { src: svg("crimson") };
    yield* deployWith(cli, declared, { icons: [own] });
    yield* deployWith(cli, shipped, {
      files: {
        "ui/index.html":
          '<!doctype html>\n<html lang="en"><head><title>Shipped</title></head><body><script type="module" src="./main.ts"></script></body></html>\n',
        "ui/main.ts": 'document.body.append("Shipped");\n',
        "ui/icon.svg":
          '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="lime"/></svg>\n',
      },
    });
    yield* deployWith(cli, faulty, { icons: [unloadable] });
    yield* openApps(web, local, "Declared");
    yield* showsIcon(web, "on Declared", card("Declared"), own);
    yield* web.act("see the icon Shipped ships", (page) =>
      card("Shipped")(page).locator(`${visible}[src*="${shipped}"]`).waitFor(),
    );
    const pictures = yield* pictureAt(web, "see only that icon on Shipped", card("Shipped"));
    expect(pictures).toEqual([expect.stringContaining(shipped)]);
    yield* web.act("see Faulty's own icon given up", (page) =>
      card("Faulty")(page).locator(`img[src="${unloadable.src}"]`).waitFor({ state: "detached" }),
    );
    yield* showsIcon(web, "on Faulty", card("Faulty"), plain);
    yield* web.checkpoint("own");
  }),
);

journey(signIn, ({ local, provider, web }) =>
  Effect.gen(function* () {
    const server = yield* startMcpServer(provider.url);
    const app = yield* importApp(
      local,
      "Repos",
      yield* server.publish("/mcp", [plain], "needs-token"),
    );
    yield* web.signIn(yield* local.signInLink);
    yield* openAccountsTab(web, local, app);
    yield* showsUsualPicture(web, "on the app's page before signing in", appHeader);
    yield* web.checkpoint("before");
    yield* openConnectDialog(web);
    yield* approve(web);
    yield* nameAccount(web, "Repos as admin");
    yield* readTools(web, local, app);
    yield* web.act("reload the app's page", async (page) => {
      await page.reload();
      await page.getByRole("button", { name: "ping", exact: true }).waitFor();
    });
    yield* web.checkpoint("after");
    yield* showsIcon(web, "on the app's page after signing in", appHeader, plain);
  }),
);

const ConnectionLink = Schema.Struct({
  execution: Schema.Struct({
    value: Schema.Struct({ value: Schema.Struct({ url: Schema.String }) }),
  }),
});

journey(account, ({ local, cli, provider, web }) =>
  Effect.gen(function* () {
    const server = yield* startMcpServer(provider.url);
    const app = yield* importApp(
      local,
      "Repos",
      yield* server.publish("/mcp", [dark, light], "tools-need-token"),
    );
    const linked = yield* cli.run([
      "call",
      "tools.executor.appAccounts.userConnect",
      "--input",
      JSON.stringify({ path: { app, requirement: "service" }, body: {} }),
    ]);
    const link = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ConnectionLink))(
      linked.rawStdout,
    );
    yield* web.signIn(yield* local.signInLink);
    yield* web.act("open the account connection link", async (page) => {
      await page.goto(link.execution.value.value.url);
      await page.getByRole("heading", { level: 1, name: "Connect Repos" }).waitFor();
    });
    yield* web.checkpoint("link");
    yield* showsIcon(web, "on the connection link's page", appHeader, light);
    const broken = yield* importApp(
      local,
      "Broken",
      yield* server.publish("/broken", [unloadable], "tools-need-token"),
    );
    yield* openAccountsTab(web, local, broken);
    yield* showsUsualPicture(web, "on Broken's Accounts tab", accountsToConnect);
    yield* openAccountsTab(web, local, app);
    yield* showsIcon(web, "on the app's Accounts tab", accountsToConnect, light);
    yield* openConnectDialog(web);
    yield* web.checkpoint("connect");
    yield* showsIcon(web, "in the connect dialog", connectDialog, light);
    yield* approve(web);
    yield* web.checkpoint("naming");
    yield* showsIcon(
      web,
      "in the Name this account dialog",
      (page) => page.getByRole("dialog", { name: "Name this account" }),
      light,
    );
    yield* nameAccount(web, "Repos as admin");
    yield* web.act("use a dark device setting", (page) =>
      page.emulateMedia({ colorScheme: "dark" }),
    );
    yield* openAccountsPage(web, local);
    yield* showsIcon(web, "on the account's row under dark", accountRow, dark);
    yield* web.act("use a light device setting", (page) =>
      page.emulateMedia({ colorScheme: "light" }),
    );
    yield* openAccountsPage(web, local);
    yield* web.checkpoint("accounts");
    yield* showsIcon(web, "on the account's row", accountRow, light);
    yield* web.act("open the account's disconnect dialog", async (page) => {
      await manageAccount(page).click();
      await page.getByRole("menuitem", { name: "Disconnect account" }).click();
      await page.getByRole("dialog").getByText("Repos as admin").first().waitFor();
    });
    yield* web.checkpoint("disconnect");
    yield* showsIcon(
      web,
      "in the disconnect dialog",
      (page) => page.getByRole("dialog", { name: "Disconnect account?" }),
      light,
    );
    yield* deployWith(cli, app, { icons: [{ src: svg("crimson") }] });
    yield* openAccountsPage(web, local);
    yield* web.checkpoint("declared");
    yield* showsIcon(web, "on the account's row after the deploy", accountRow, light);
  }),
);

journey(sharedAccount, ({ local, provider, web }) =>
  Effect.gen(function* () {
    const server = yield* startMcpServer(provider.url);
    const older = { src: svg("olive") };
    const newer = { src: svg("orchid") };
    const url = yield* server.publish("/mcp", [older], "tools-need-token");
    const first = yield* importApp(local, "Repos", url);
    yield* request(local, "PATCH", `/v1/apps/${first}/name`, { name: "Older" });
    yield* server.publish("/mcp", [newer], "tools-need-token");
    const second = yield* importApp(local, "Repos", url);
    yield* web.signIn(yield* local.signInLink);
    yield* openAccountsTab(web, local, second);
    yield* openConnectDialog(web);
    yield* approve(web);
    yield* nameAccount(web, "Repos as admin");
    yield* readTools(web, local, second);
    yield* openAccountsPage(web, local);
    yield* web.checkpoint("newer");
    yield* showsIcon(web, "with the newer app linked", accountRow, newer);
    yield* server.publish("/mcp", [older], "tools-need-token");
    const saved = yield* request(local, "GET", "/v1/accounts?owner=local").pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Accounts))),
    );
    const connected = saved.find((entry) => entry.label === "Repos as admin")?.id;
    yield* request(local, "PUT", `/dashboard/api/apps/${first}/accounts/user/service/${connected}`);
    yield* openAccountsPage(web, local);
    yield* web.checkpoint("both");
    yield* showsIcon(web, "with both apps linked", accountRow, older);
  }),
);

journey(changed, ({ local, web }) =>
  Effect.gen(function* () {
    const server = yield* startMcpServer();
    const names = ["Changing", "Emptied", "Failing"] as const;
    const ids: Record<string, string> = {};
    for (const name of names)
      ids[name] = yield* importApp(local, name, yield* server.publish(`/${name}`, [plain]));
    yield* web.signIn(yield* local.signInLink);
    yield* openApps(web, local, "Changing");
    yield* web.checkpoint("before");
    for (const name of names) yield* showsIcon(web, `on ${name}`, card(name), plain);
    const next = { src: svg("crimson") };
    yield* server.publish("/Changing", [next]);
    yield* server.publish("/Emptied", undefined);
    yield* server.publish("/Failing", [next], "unavailable");
    yield* readTools(web, local, ids.Changing ?? "");
    yield* readTools(web, local, ids.Emptied ?? "");
    yield* web.act("open Failing's tools and see the read fail", async (page) => {
      await page.goto(`${local.origin}/apps/${ids.Failing}?view=tools`);
      await page.getByRole("main").getByRole("alert").first().waitFor();
    });
    yield* openApps(web, local, "Changing");
    yield* web.checkpoint("after");
    yield* showsIcon(web, "on Changing after the read", card("Changing"), next);
    yield* showsUsualPicture(web, "on Emptied after the read", card("Emptied"));
    yield* showsIcon(web, "on Failing after the failed read", card("Failing"), plain);
  }),
);
