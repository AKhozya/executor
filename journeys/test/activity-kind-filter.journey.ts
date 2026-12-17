import { dirname, join } from "node:path";
import { expect } from "@effect/vitest";
import { PGlite } from "@electric-sql/pglite";
import type { CliDriver, LocalInstance, McpDriver } from "@executor-js/lab";
import { Effect, Redacted, Schema } from "effect";
import { frameworkVersion } from "../src/implementation/fixtures.ts";
import { journey } from "../src/implementation/harness.ts";
import { changes, sharedLink } from "../src/journeys/activity-kind-filter.ts";
import { answer, Linked, openLink } from "./support/approvals.ts";
import { callRow as row, toolCalls as calls } from "./support/hosted-pages.ts";
import { addSource } from "./support/notebook.ts";

type Person = Parameters<typeof openLink>[0];
type Page = Parameters<Parameters<Person["act"]>[1]>[0];

const ledger = `import { defineApp, mutation, object, query, router } from "apps";
import { always } from "apps/operations/approval";

const balance = query({ description: "Read the balance", input: object({}) }, async () => ({ balance: 0 }));
const post = mutation({ description: "Post an entry", input: object({}) }, async () => ({ posted: true }));
const refund = mutation({ description: "Refund an entry", input: object({}) }, async () => {
  throw new Error("Nothing to refund.");
});
const close = mutation(
  { description: "Close the ledger", input: object({}), approval: always() },
  async () => ({ closed: true }),
);

export default defineApp({}, { tools: router({ balance, post, refund, close }) });
`;

const addLedger = (cli: CliDriver) =>
  Effect.gen(function* () {
    const version = yield* frameworkVersion(cli);
    return yield* addSource(cli, {
      name: "Ledger",
      deploy: true,
      files: {
        "index.ts": ledger,
        "package.json": `${JSON.stringify({ name: "ledger", private: true, type: "module", dependencies: { apps: version } }, null, 2)}\n`,
      },
    });
  });

const call = (mcp: McpDriver, tool: string) =>
  mcp.call("call", { calls: [{ path: `tools.ledger.${tool}`, input: {} }] });

const openActivity = (web: Person, local: LocalInstance, search = "") =>
  Effect.gen(function* () {
    yield* web.act("open Activity", (page) =>
      page.goto(new URL(`/activity${search}`, local.url).href),
    );
    yield* web.act("see Activity's calls", async (page) => {
      await page.getByRole("heading", { level: 1, name: "Activity" }).waitFor();
      await calls(page).waitFor();
    });
  });

const ageRefund = (local: LocalInstance) =>
  Effect.gen(function* () {
    yield* local.down;
    yield* Effect.promise(async () => {
      const database = await PGlite.create(join(dirname(local.apiKeyFile), "executor.pglite"));
      await database.query(
        "update local_tool_calls set started_at = started_at - interval '3 days' where tool = 'refund'",
      );
      await database.close();
    });
    yield* local.up;
  });

const openKinds = async (page: Page) => {
  await page.getByRole("button", { name: /^Filter/u }).click();
  await page.getByRole("menuitem", { name: /^Kind/u }).click();
};
const chooseKind = async (page: Page, kind: string) => {
  await openKinds(page);
  await page.getByRole("menuitemradio", { name: kind, exact: true }).click();
};
const chip = (page: Page, kind: string) =>
  page.getByRole("button", { name: `Remove filter Kind: ${kind}`, exact: true });
const summary = (page: Page, count: number) =>
  page
    .getByRole("status")
    .filter({ hasText: `${count} tool call${count === 1 ? "" : "s"} in the last 7 days` });
const kindOf = (page: Page) => new URL(page.url()).searchParams.get("kind");

journey(changes, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    const app = yield* addLedger(cli);
    yield* call(mcp, "balance");
    yield* web.signIn(yield* local.signInLink);
    yield* openActivity(web, local);
    yield* web.act("see the read", (page) => row(page, "balance").waitFor());
    const everyKind = yield* web.checkpoint("every-kind");
    expect(everyKind).not.toContain("Remove filter Kind");

    yield* web.act("open the Filter menu", async (page) => {
      await page.getByRole("button", { name: "Filter", exact: true }).click();
      await page.getByRole("menuitem", { name: /^Status/u }).waitFor();
    });
    const filters = yield* web.read("read the filters in order", (page) =>
      page.getByRole("menuitem").allInnerTexts(),
    );
    const status = filters.findIndex((text) => text.trim().startsWith("Status"));
    expect(filters[status + 1]?.trim()).toMatch(/^Kind/u);
    yield* web.act("open Kind", async (page) => {
      await page.getByRole("menuitem", { name: /^Kind/u }).click();
      await page
        .getByRole("menuitemradio", { name: "All kinds", exact: true, checked: true })
        .waitFor();
    });
    const choices = yield* web.read("read the kinds in order", (page) =>
      page.getByRole("menuitemradio").allInnerTexts(),
    );
    expect(choices.map((text) => text.trim())).toEqual([
      "All kinds",
      "Reads only",
      "Can make changes",
    ]);
    yield* web.checkpoint("choices");

    yield* call(mcp, "post");
    yield* call(mcp, "refund");
    const asked = yield* call(mcp, "close").pipe(
      Effect.flatMap((made) => Schema.decodeUnknownEffect(Linked)(made.raw)),
    );
    yield* web.act("open the link the agent shows", (page) => page.goto(asked.approvalUrl));
    yield* answer(web, "Decline");
    yield* mcp.call("resume", { requestId: asked.requestId });
    const key = Redacted.value(yield* local.apiKey);
    yield* web.act("call a tool the app does not have", (page) =>
      page.request.post(new URL("/v1/tools/call", local.url).href, {
        headers: { authorization: `Bearer ${key}` },
        data: { app: app.id, tool: "missing", input: {} },
      }),
    );
    yield* openActivity(web, local);
    yield* web.act("see every call", (page) => summary(page, 5).waitFor());

    yield* web.act("choose Can make changes", (page) => chooseKind(page, "Can make changes"));
    yield* web.act("see only the changes", async (page) => {
      await chip(page, "Can make changes").waitFor();
      await summary(page, 3).waitFor();
    });
    const writes = yield* web.checkpoint("can-make-changes");
    expect(writes).toMatch(/button "post [^"]*Succeeded/u);
    expect(writes).toMatch(/button "refund [^"]*Failed/u);
    expect(writes).toMatch(/button "close [^"]*Denied/u);
    expect(writes).not.toContain('button "balance');
    expect(writes).not.toContain("A tool the app does not have");
    expect(yield* web.read("read the address", async (page) => kindOf(page))).toBe("mutation");

    const everyCallAgain = web.act("see every call again", async (page) => {
      await summary(page, 5).waitFor();
      for (const tool of ["balance", "post", "refund", "close"]) await row(page, tool).waitFor();
      await calls(page).getByText("A tool the app does not have").waitFor();
      await page.getByRole("button", { name: "Filter", exact: true }).waitFor();
      await page.getByRole("button", { name: /^Remove filter/u }).waitFor({ state: "detached" });
    });
    const noKind = web.read("read the address", async (page) => kindOf(page));
    yield* web.act("remove the chip", (page) => chip(page, "Can make changes").click());
    yield* everyCallAgain;
    expect(yield* noKind).toBeNull();

    yield* web.act("choose Reads only", (page) => chooseKind(page, "Reads only"));
    yield* web.act("see only the read", async (page) => {
      await chip(page, "Reads only").waitFor();
      await summary(page, 1).waitFor();
    });
    const reads = yield* web.checkpoint("reads-only");
    expect(reads).toContain('button "Filter, 1 applied"');
    expect(reads).toContain('button "balance');
    expect(reads).not.toMatch(/button "(?:post|refund|close) /u);
    expect(reads).not.toContain("A tool the app does not have");
    expect(yield* web.read("read the address", async (page) => kindOf(page))).toBe("query");
    yield* web.act("choose All kinds", (page) => chooseKind(page, "All kinds"));
    yield* everyCallAgain;
    expect(yield* noKind).toBeNull();

    yield* web.act("choose Can make changes again", (page) => chooseKind(page, "Can make changes"));
    yield* web.act("choose Clear filters", async (page) => {
      await page.getByRole("button", { name: "Filter, 1 applied", exact: true }).click();
      await page.getByRole("menuitem", { name: "Clear filters" }).click();
    });
    yield* everyCallAgain;
    expect(yield* noKind).toBeNull();

    yield* mcp.call("execute", {
      code: "for (let i = 0; i < 52; i++) { await tools.ledger.post({}); if (i % 10 === 0) await tools.ledger.balance({}); } return 52;",
    });
    yield* openActivity(web, local, "?kind=mutation");
    yield* web.act("see the first page of changes", async (page) => {
      await summary(page, 55).waitFor();
      await page.getByRole("button", { name: "Load more tool calls" }).click();
      await page.getByRole("button", { name: "Load more tool calls" }).waitFor({
        state: "detached",
      });
      await row(page, "refund").waitFor();
    });
    const loaded = yield* web.read("count the loaded calls", async (page) => ({
      posts: await row(page, "post").count(),
      reads: await row(page, "balance").count(),
    }));
    expect(loaded).toEqual({ posts: 53, reads: 0 });
  }),
);

journey(sharedLink, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addLedger(cli);
    yield* call(mcp, "balance");
    yield* call(mcp, "post");
    yield* call(mcp, "refund");
    yield* web.signIn(yield* local.signInLink);
    yield* openActivity(web, local, "?kind=mutation");
    yield* web.act("see the posted entry", (page) => row(page, "post").waitFor());
    const opened = yield* web.checkpoint("opened");
    expect(opened).toContain('button "Remove filter Kind: Can make changes"');
    expect(opened).toContain("2 tool calls in the last 7 days");
    expect(opened).toContain('button "refund');
    expect(opened).not.toContain('button "balance');
    yield* web.act("reload the page", (page) => page.reload());
    yield* web.act("see the same list and chip", async (page) => {
      await chip(page, "Can make changes").waitFor();
      await summary(page, 2).waitFor();
      await row(page, "post").waitFor();
      await row(page, "refund").waitFor();
      await row(page, "balance").waitFor({ state: "detached" });
    });

    yield* web.act("add Status: Succeeded", async (page) => {
      await page.getByRole("button", { name: "Filter, 1 applied", exact: true }).click();
      await page.getByRole("menuitem", { name: /^Status/u }).click();
      await page.getByRole("menuitemradio", { name: "Succeeded", exact: true }).click();
    });
    yield* web.act("see one completed change", (page) => summary(page, 1).waitFor());
    const completed = yield* web.checkpoint("completed");
    expect(completed).toContain('button "Filter, 2 applied"');
    expect(completed).toContain('button "post');
    expect(completed).not.toMatch(/button "(?:refund|balance) /u);

    yield* web.act("search for the balance among the changes", (page) =>
      page.getByRole("textbox", { name: "Search or paste a reference" }).fill("balance"),
    );
    yield* web.act("see that nothing matches", (page) =>
      page.getByText("No tool calls match", { exact: true }).waitFor(),
    );
    const none = yield* web.checkpoint("none-match");
    expect(none).toContain('button "Clear filters"');
    yield* web.act("clear the filters", (page) =>
      page.getByRole("button", { name: "Clear filters", exact: true }).click(),
    );
    yield* web.act("see the read the search finds", async (page) => {
      await row(page, "balance").waitFor();
      await chip(page, "Can make changes").waitFor({ state: "detached" });
    });

    yield* web.act("open the read's details", (page) => row(page, "balance").click());
    const reference = yield* web.read("read its reference", async (page) =>
      (await page.getByRole("region", { name: /^Details of call_/u }).getAttribute("aria-label"))
        ?.split(" ")
        .at(-1),
    );
    yield* openActivity(web, local, `?kind=mutation&q=${reference ?? ""}`);
    yield* web.act("see the read despite the filter", async (page) => {
      await page.getByText("Filters do not apply to a reference.").waitFor();
      await row(page, "balance").waitFor();
    });
    const found = yield* web.checkpoint("reference");
    expect(found).toContain("1 tool call with this reference");
    expect(found).not.toContain("Remove filter Kind");

    yield* openActivity(web, local, "?kind=other");
    yield* web.act("see every call and no filter", async (page) => {
      await summary(page, 3).waitFor();
      await page.getByRole("button", { name: "Filter", exact: true }).waitFor();
      await page.getByRole("button", { name: /^Remove filter/u }).waitFor({ state: "detached" });
    });

    yield* ageRefund(local);
    yield* openActivity(web, local, "?kind=mutation&range=24h");
    yield* web.act("see only the change made today", async (page) => {
      await chip(page, "Can make changes").waitFor();
      await page
        .getByRole("status")
        .filter({ hasText: "1 tool call in the last 24 hours" })
        .waitFor();
      await row(page, "post").waitFor();
    });
  }),
);
