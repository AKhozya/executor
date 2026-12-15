import { expect } from "@effect/vitest";
import type { CliDriver, McpDriver, Page } from "@executor-js/lab";
import { Effect, Schema } from "effect";
import { frameworkVersion } from "../src/implementation/fixtures.ts";
import { journey } from "../src/implementation/harness.ts";
import { filterKind } from "../src/journeys/local-activity-kind.ts";
import { answer, Linked } from "./support/approvals.ts";
import { callRow as row } from "./support/hosted-pages.ts";
import { addSource } from "./support/notebook.ts";

const journalIndex = `import { defineApp, mutation, object, query, router } from "apps";
import { always } from "apps/operations/approval";

const read = query({ description: "Read a page", input: object({}) }, async () => ({ page: 1 }));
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

export default defineApp({}, { tools: router({ read, write, smudge, seal }) });
`;

const addJournal = (cli: CliDriver) =>
  Effect.gen(function* () {
    const version = yield* frameworkVersion(cli);
    return yield* addSource(cli, {
      name: "Journal",
      deploy: true,
      files: {
        "index.ts": journalIndex,
        "package.json": `${JSON.stringify({ name: "journal", private: true, type: "module", dependencies: { apps: version } }, null, 2)}\n`,
      },
    });
  });

const call = (mcp: McpDriver, tool: string) =>
  mcp.call("call", { calls: [{ path: `tools.journal.${tool}`, input: {} }] });

const heading = (page: Page) => page.getByRole("heading", { level: 1, name: "Activity" });

const filterButton = (page: Page) => page.getByRole("button", { name: /^Filter(?:, |$)/u });

const chooseKind = async (page: Page, choice: string) => {
  await filterButton(page).click();
  await page.getByRole("menuitem", { name: /^Kind/u }).click();
  await page.getByRole("menuitemradio", { name: choice, exact: true }).click();
};

const kindChip = (page: Page, choice: string) =>
  page.getByRole("button", { name: `Remove filter Kind: ${choice}`, exact: true });

const rows = (tree: string, tool: string) =>
  tree.match(new RegExp(`button "${tool} `, "gu"))?.length ?? 0;

const listed = (tree: string) => ({
  read: rows(tree, "read"),
  write: rows(tree, "write"),
  smudge: rows(tree, "smudge"),
  seal: rows(tree, "seal"),
});

const everyCall = { read: 1, write: 1, smudge: 1, seal: 2 };
const onlyReads = { read: 1, write: 0, smudge: 0, seal: 0 };
const onlyWrites = { read: 0, write: 1, smudge: 1, seal: 2 };

journey(filterKind, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    const address = (query: string) => new URL(`/activity${query}`, local.url).href;
    yield* addJournal(cli);
    yield* call(mcp, "read");
    yield* web.signIn(yield* local.signInLink);
    yield* web.act("open Activity from the sidebar", (page) =>
      page.getByRole("navigation").getByRole("link", { name: "Activity" }).click(),
    );
    yield* web.act("see the read", (page) => row(page, "read").waitFor());

    yield* web.act("open the Filter menu", async (page) => {
      await filterButton(page).click();
      await page.getByRole("menuitem", { name: /^Kind/u }).waitFor();
    });
    const menu = yield* web.checkpoint("menu");
    expect(menu).toMatch(/menuitem "Status All statuses".*\n\s*- menuitem "Kind All kinds"/u);
    yield* web.act("open Kind", async (page) => {
      await page.getByRole("menuitem", { name: /^Kind/u }).click();
      await page.getByRole("group", { name: "Kind", exact: true }).waitFor();
    });
    yield* web.checkpoint("choices");
    const choices = yield* web.read("read the choices of Kind", (page) =>
      page
        .getByRole("group", { name: "Kind", exact: true })
        .getByRole("menuitemradio")
        .allInnerTexts(),
    );
    expect(choices.map((choice) => choice.trim())).toEqual([
      "All kinds",
      "Reads only",
      "Can make changes",
    ]);

    yield* call(mcp, "write");
    yield* call(mcp, "smudge");
    const asked = yield* call(mcp, "seal").pipe(
      Effect.flatMap((made) => Schema.decodeUnknownEffect(Linked)(made.raw)),
    );
    yield* web.act("open the link the agent shows", (page) => page.goto(asked.approvalUrl));
    yield* web.act("see the request to review", (page) =>
      page.getByRole("heading", { name: "Review tool request" }).waitFor(),
    );
    yield* answer(web, "Decline");
    yield* mcp.call("resume", { requestId: asked.requestId });
    yield* call(mcp, "seal");
    yield* web.act("open Activity again", (page) => page.goto(address("")));
    yield* web.act("see the calls", async (page) => {
      await heading(page).waitFor();
      await row(page, "smudge").waitFor();
    });

    yield* web.act("choose Can make changes", async (page) => {
      await chooseKind(page, "Can make changes");
      await kindChip(page, "Can make changes").waitFor();
      await row(page, "read").waitFor({ state: "detached" });
    });
    const changes = yield* web.checkpoint("changes");
    expect(listed(changes)).toEqual(onlyWrites);
    expect(changes.match(/button "\w+ write Journal/gu)?.length).toBe(4);
    expect(changes).toContain("4 tool calls in the last 7 days");
    const statuses = yield* web.checkpoint("every-status");
    expect(statuses).toMatch(/button "write [^"]*Succeeded/u);
    expect(statuses).toMatch(/button "smudge [^"]*Failed/u);
    expect(statuses).toMatch(/button "seal [^"]*Denied/u);
    expect(statuses).toMatch(/button "seal [^"]*Needs approval/u);
    const chip = yield* web.checkpoint("chip");
    expect(chip).toContain('button "Remove filter Kind: Can make changes"');
    expect(chip).toContain('button "Filter, 1 applied"');

    yield* web.act("click the chip", async (page) => {
      await kindChip(page, "Can make changes").click();
      await row(page, "read").waitFor();
    });
    const chipRemoved = yield* web.checkpoint("chip-removed");
    expect(listed(chipRemoved)).toEqual(everyCall);
    expect(chipRemoved).not.toContain("Remove filter");

    yield* web.act("choose Reads only", async (page) => {
      await chooseKind(page, "Reads only");
      await kindChip(page, "Reads only").waitFor();
      await row(page, "write").waitFor({ state: "detached" });
    });
    const reads = yield* web.checkpoint("reads");
    expect(listed(reads)).toEqual(onlyReads);
    expect(reads).toContain("1 tool call in the last 7 days");

    const readsAddress = yield* web.read("read the page address", (page) =>
      Promise.resolve(page.url()),
    );
    expect(new URL(readsAddress).searchParams.get("kind")).toBe("query");
    yield* web.act("reload the address", async (page) => {
      await page.reload();
      await row(page, "read").waitFor();
    });
    const reopened = yield* web.checkpoint("reopened");
    expect(listed(reopened)).toEqual(onlyReads);
    expect(reopened).toContain('button "Remove filter Kind: Reads only"');

    yield* web.act("choose All kinds", async (page) => {
      await chooseKind(page, "All kinds");
      await row(page, "write").waitFor();
    });
    const allKinds = yield* web.checkpoint("all-kinds");
    expect(listed(allKinds)).toEqual(everyCall);
    expect(allKinds).not.toContain("Remove filter");

    yield* web.act("open an address with kind=mutation", async (page) => {
      await page.goto(address("?kind=mutation"));
      await row(page, "write").waitFor();
    });
    const linked = yield* web.checkpoint("linked");
    expect(listed(linked)).toEqual(onlyWrites);
    expect(linked).toContain('button "Remove filter Kind: Can make changes"');

    yield* web.act("choose the status Failed as well", async (page) => {
      await filterButton(page).click();
      await page.getByRole("menuitem", { name: /^Status/u }).click();
      await page.getByRole("menuitemradio", { name: "Failed", exact: true }).click();
      await row(page, "write").waitFor({ state: "detached" });
    });
    const combined = yield* web.checkpoint("combined");
    expect(listed(combined)).toEqual({ read: 0, write: 0, smudge: 1, seal: 0 });
    expect(combined).toContain('button "Filter, 2 applied"');
    expect(combined).toContain("1 tool call in the last 7 days");

    yield* web.act("choose Clear filters", async (page) => {
      await filterButton(page).click();
      await page.getByRole("menuitem", { name: "Clear filters" }).click();
      await row(page, "read").waitFor();
    });
    const cleared = yield* web.checkpoint("cleared");
    expect(listed(cleared)).toEqual(everyCall);
    expect(cleared).not.toContain("Remove filter");

    yield* web.act("open an address with an unknown kind", async (page) => {
      await page.goto(address("?kind=destructive"));
      await row(page, "read").waitFor();
    });
    const unknownKind = yield* web.checkpoint("unknown-kind");
    expect(listed(unknownKind)).toEqual(everyCall);
    expect(unknownKind).not.toContain("Remove filter");

    yield* web.act("open the details of the write", async (page) => {
      await row(page, "write").click();
      await page.getByRole("region", { name: /^Details of call_/u }).waitFor();
    });
    const details = yield* web.read("read the write's reference", (page) =>
      page.getByRole("region", { name: /^Details of call_/u }).getAttribute("aria-label"),
    );
    const reference = (details ?? "").replace("Details of ", "");
    yield* web.act("choose Reads only and paste the write's reference", async (page) => {
      await chooseKind(page, "Reads only");
      await kindChip(page, "Reads only").waitFor();
      await page.getByPlaceholder("Search or paste a reference").fill(reference);
      await page.getByText("Filters do not apply to a reference.").waitFor();
      await row(page, "write").waitFor();
    });
    const found = yield* web.checkpoint("reference");
    expect(listed(found)).toEqual({ read: 0, write: 1, smudge: 0, seal: 0 });
    expect(found).toContain("Filters do not apply to a reference.");

    yield* mcp.call("execute", {
      code: "for (let page = 1; page <= 54; page++) { await tools.journal.read({}); if (page % 18 === 0) await tools.journal.write({}); } return 54;",
    });
    yield* web.act("open the address with kind=query", async (page) => {
      await page.goto(address("?kind=query"));
      await page.getByRole("button", { name: "Load more tool calls" }).waitFor();
    });
    const firstPage = yield* web.checkpoint("first-page");
    expect(listed(firstPage)).toEqual({ ...onlyReads, read: 50 });
    expect(firstPage).toContain("55 tool calls in the last 7 days");
    yield* web.act("choose Load more", async (page) => {
      await page.getByRole("button", { name: "Load more tool calls" }).click();
      await page
        .getByRole("button", { name: "Load more tool calls" })
        .waitFor({ state: "detached" });
    });
    const allReads = yield* web.checkpoint("all-reads");
    expect(listed(allReads)).toEqual({ ...onlyReads, read: 55 });
  }),
);
