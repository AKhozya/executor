import { expect } from "@effect/vitest";
import type { CliDriver, LocalInstance, McpDriver } from "@executor-js/lab";
import { Effect } from "effect";
import { frameworkVersion } from "../src/implementation/fixtures.ts";
import { journey } from "../src/implementation/harness.ts";
import { clear, link, loadMore, writes } from "../src/journeys/local-activity-kind.ts";
import type { openLink } from "./support/approvals.ts";
import { callRow as row } from "./support/hosted-pages.ts";
import { addSource } from "./support/notebook.ts";

type Person = Parameters<typeof openLink>[0];
type Page = Parameters<typeof row>[0];

const notesIndex = `import { defineApp, mutation, object, query, router } from "apps";

const list = query({ description: "List the notes", input: object({}) }, async () => ({
  notes: [],
}));

const add = mutation({ description: "Add a note", input: object({}) }, async () => ({
  added: true,
}));

const publish = mutation({ description: "Publish the notes", input: object({}) }, async () => {
  throw new Error("The notes are locked.");
});

const erase = mutation(
  {
    description: "Erase every note",
    input: object({}),
    annotations: { destructiveHint: true },
  },
  async () => ({ erased: true }),
);

export default defineApp({}, { tools: router({ list, add, publish, erase }) });
`;

const addNotes = (cli: CliDriver) =>
  Effect.gen(function* () {
    const version = yield* frameworkVersion(cli);
    return yield* addSource(cli, {
      name: "Notes",
      deploy: true,
      files: {
        "index.ts": notesIndex,
        "package.json": `${JSON.stringify({ name: "notes", private: true, type: "module", dependencies: { apps: version } }, null, 2)}\n`,
      },
    });
  });

const callNotes = (mcp: McpDriver, ...tools: ReadonlyArray<string>) =>
  Effect.forEach(
    tools,
    (tool) => mcp.call("call", { calls: [{ path: `tools.notes.${tool}`, input: {} }] }),
    { discard: true },
  );

const openActivity = (web: Person, address: string) =>
  Effect.gen(function* () {
    yield* web.act(`open ${address}`, (page) => page.goto(new URL(address, page.url()).href));
    yield* web.act("see Activity", (page) =>
      page.getByRole("heading", { level: 1, name: "Activity" }).waitFor(),
    );
  });

const signInToActivity = (web: Person, local: LocalInstance, address: string) =>
  Effect.gen(function* () {
    yield* web.signIn(yield* local.signInLink);
    yield* openActivity(web, address);
  });

const openFilter = (page: Page) => page.getByRole("button", { name: /^Filter/u }).click();

const chooseKind = (web: Person, kind: string) =>
  web.act(`choose Kind: ${kind}`, async (page) => {
    await openFilter(page);
    await page.getByRole("menuitem", { name: /^Kind/u }).click();
    await page.getByRole("menuitemradio", { name: kind, exact: true }).click();
  });

const chip = (page: Page, kind: string) =>
  page.getByRole("button", { name: `Remove filter Kind: ${kind}`, exact: true });

const anyChip = (page: Page) => page.getByRole("button", { name: /^Remove filter /u });

const rowsOf = (tree: string) =>
  Array.from(tree.matchAll(/button "(\w+) (?:write )?Notes /gu), (match) => match[1]);

journey(writes, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addNotes(cli);
    yield* callNotes(mcp, "list", "add", "publish", "erase");
    yield* signInToActivity(web, local, "/activity");
    yield* web.act("see the calls", (page) => row(page, "list").waitFor());
    yield* web.act("open the Filter menu", async (page) => {
      await openFilter(page);
      await page.getByRole("menuitem", { name: /^Status/u }).waitFor();
    });
    const menu = yield* web.checkpoint("menu");
    expect(
      Array.from(menu.matchAll(/menuitem "(App|Status|Kind|Agent|Time range)\b/gu), (m) => m[1]),
    ).toEqual(["App", "Status", "Kind", "Agent", "Time range"]);
    expect(menu).toContain('menuitem "Kind All kinds"');
    yield* web.act("open Kind", async (page) => {
      await page.getByRole("menuitem", { name: /^Kind/u }).click();
      await page.getByRole("menuitemradio", { name: "Destructive", exact: true }).waitFor();
    });
    const choices = yield* web.checkpoint("choices");
    expect(Array.from(choices.matchAll(/menuitemradio "([^"]+)"/gu), (m) => m[1])).toEqual([
      "All kinds",
      "Read",
      "Write",
      "Destructive",
    ]);
    expect(choices).toContain('menuitemradio "All kinds" [checked]');
    yield* web.act("choose Write", async (page) => {
      await page.getByRole("menuitemradio", { name: "Write", exact: true }).click();
      await chip(page, "Write").waitFor();
      await page.waitForURL(/[?&]kind=write(?:&|$)/u);
      await row(page, "list").waitFor({ state: "detached" });
    });
    const write = yield* web.checkpoint("write");
    expect(rowsOf(write)).toEqual(["erase", "publish", "add"]);
    expect(write).toContain("3 tool calls in the last 7 days");
    expect(write).toContain('button "Filter, 1 applied"');
    yield* web.act("add Status: Succeeded", async (page) => {
      await openFilter(page);
      await page.getByRole("menuitem", { name: /^Status/u }).click();
      await page.getByRole("menuitemradio", { name: "Succeeded", exact: true }).click();
      await page.getByRole("button", { name: "Remove filter Status: Succeeded" }).waitFor();
      await row(page, "publish").waitFor({ state: "detached" });
    });
    const succeeded = yield* web.checkpoint("succeeded");
    expect(rowsOf(succeeded)).toEqual(["erase", "add"]);
    expect(succeeded).toContain("2 tool calls in the last 7 days");
  }),
);

journey(link, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addNotes(cli);
    yield* callNotes(mcp, "list", "add", "erase");
    yield* signInToActivity(web, local, "/activity?kind=destructive");
    yield* web.act("see the erased note", (page) => row(page, "erase").waitFor());
    const destructive = yield* web.checkpoint("destructive");
    expect(rowsOf(destructive)).toEqual(["erase"]);
    expect(destructive).toContain('button "Remove filter Kind: Destructive"');
    yield* web.act("reload the page", (page) => page.reload());
    yield* web.act("see the same call and chip", async (page) => {
      await chip(page, "Destructive").waitFor();
      await row(page, "erase").waitFor();
      await row(page, "add").waitFor({ state: "detached" });
    });
    yield* openActivity(web, "/activity?kind=read");
    yield* web.act("see only the read", async (page) => {
      await chip(page, "Read").waitFor();
      await row(page, "list").waitFor();
      await row(page, "erase").waitFor({ state: "detached" });
    });
    yield* openActivity(web, "/activity?kind=everything");
    yield* web.act("see every call and no chip for an unknown kind", async (page) => {
      await row(page, "list").waitFor();
      await row(page, "erase").waitFor();
      await anyChip(page).waitFor({ state: "detached" });
    });
  }),
);

journey(clear, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addNotes(cli);
    yield* callNotes(mcp, "list", "add");
    yield* signInToActivity(web, local, "/activity?kind=destructive");
    const none = yield* web.checkpoint("none");
    expect(none).toContain("No tool calls match");
    expect(none).toContain('button "Clear filters"');
    expect(none).toContain('button "Filter, 1 applied"');
    yield* web.act("choose Clear filters", async (page) => {
      await page.getByRole("button", { name: "Clear filters" }).click();
      await row(page, "list").waitFor();
    });
    const cleared = yield* web.checkpoint("cleared");
    expect(rowsOf(cleared)).toEqual(["add", "list"]);
    expect(cleared).not.toContain("Remove filter");
    yield* chooseKind(web, "Write");
    yield* web.act("remove the Kind: Write chip", async (page) => {
      await row(page, "list").waitFor({ state: "detached" });
      await chip(page, "Write").click();
      await row(page, "list").waitFor();
    });
    yield* chooseKind(web, "Read");
    yield* web.act("see only the read", async (page) => {
      await chip(page, "Read").waitFor();
      await row(page, "list").waitFor();
      await row(page, "add").waitFor({ state: "detached" });
    });
    yield* chooseKind(web, "All kinds");
    yield* web.act("see both calls and no chip", async (page) => {
      await row(page, "add").waitFor();
      await anyChip(page).waitFor({ state: "detached" });
    });
  }),
);

journey(loadMore, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addNotes(cli);
    yield* mcp.call("execute", {
      code: "for (let turn = 1; turn <= 52; turn++) { await tools.notes.add({}); if (turn % 10 === 1) await tools.notes.list({}); } return 52;",
    });
    yield* signInToActivity(web, local, "/activity?kind=write");
    yield* web.act("load the older calls", async (page) => {
      await page.getByRole("button", { name: "Load more tool calls" }).click();
      await page
        .getByRole("button", { name: "Load more tool calls" })
        .waitFor({ state: "detached" });
    });
    const all = yield* web.checkpoint("all-writes");
    expect(rowsOf(all)).toEqual(Array.from({ length: 52 }, () => "add"));
    expect(all).toContain("52 tool calls in the last 7 days");
  }),
);
