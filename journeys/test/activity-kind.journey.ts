import { PGlite } from "@electric-sql/pglite";
import { expect } from "@effect/vitest";
import type { BrowserDriver, CliDriver, LocalInstance, McpDriver, Page } from "@executor-js/lab";
import { Effect, Path, Schema } from "effect";
import { frameworkVersion } from "../src/implementation/fixtures.ts";
import { journey } from "../src/implementation/harness.ts";
import { changes, choices, older, range, reads, reference } from "../src/journeys/activity-kind.ts";
import { answer, askToRecord, Linked, openLink } from "./support/approvals.ts";
import { callRow as row, toolCalls as calls } from "./support/hosted-pages.ts";
import { addNotebook, addSource, addTally } from "./support/notebook.ts";

type Reviewer = Pick<BrowserDriver, "act" | "read" | "signIn">;

const read = "count";
const change = "add";
const unknown = "confirm";

const callTally = (mcp: McpDriver, tool: string) =>
  mcp.call("call", { calls: [{ path: `tools.tally.${tool}`, input: {} }] });

const visit = (web: Reviewer, address: string) =>
  Effect.gen(function* () {
    yield* web.act(`open ${address}`, (page) => page.goto(new URL(address, page.url()).href));
    yield* web.act("see Activity", (page) =>
      page.getByRole("heading", { level: 1, name: "Activity" }).waitFor(),
    );
  });

const signInTo = (web: Reviewer, local: LocalInstance, address: string) =>
  Effect.gen(function* () {
    yield* web.signIn(yield* local.signInLink);
    yield* web.act("see the dashboard", (page) =>
      page.getByRole("heading", { level: 1, name: /^Apps/u }).waitFor(),
    );
    yield* visit(web, address);
  });

const openFilters = (web: Reviewer) =>
  web.act("open the filters", async (page) => {
    await page.getByRole("button", { name: /^Filter/u }).click();
    await page.getByRole("menuitem", { name: /^Status/u }).waitFor();
  });

const openKind = (web: Reviewer) =>
  web.act("open Kind", async (page) => {
    await page.getByRole("menuitem", { name: /^Kind/u }).click();
    await page.getByRole("menuitemradio", { name: "All kinds" }).waitFor();
  });

const chooseKind = (web: Reviewer, kind: "All kinds" | "Reads only" | "Can make changes") =>
  Effect.gen(function* () {
    yield* openFilters(web);
    yield* openKind(web);
    yield* web.act(`choose ${kind}`, (page) =>
      page.getByRole("menuitemradio", { name: kind }).click(),
    );
  });

const chip = (page: Page, kind: "Reads only" | "Can make changes") =>
  page.getByRole("button", { name: `Remove filter Kind: ${kind}`, exact: true });

const seeChip = (web: Reviewer, kind: "Reads only" | "Can make changes") =>
  web.act(`see the ${kind} chip`, (page) => chip(page, kind).waitFor());

const seeCalls = (web: Reviewer, tools: readonly string[]) =>
  web.act(`see ${tools.join(", ")}`, async (page) => {
    for (const tool of tools) await row(page, tool).waitFor();
  });

const shown = (web: Reviewer, tools: readonly string[]) =>
  web.read("read what Activity shows", async (page) => {
    const listed: string[] = [];
    for (const tool of tools) if ((await row(page, tool).count()) > 0) listed.push(tool);
    return {
      listed,
      rows: await calls(page).getByRole("listitem").count(),
      chips: await page.getByRole("button", { name: /^Remove filter /u }).count(),
      kind: new URL(page.url()).searchParams.get("kind"),
    };
  });

const unfiltered = (tools: readonly string[]) => ({
  listed: tools,
  rows: tools.length,
  chips: 0,
  kind: null,
});

const addKiln = (cli: CliDriver) =>
  Effect.gen(function* () {
    const version = yield* frameworkVersion(cli);
    return yield* addSource(cli, {
      name: "Kiln",
      deploy: true,
      files: {
        "index.ts": `import { defineApp, mutation, object, router } from "apps";

const fire = mutation({ description: "Fire the kiln", input: object({}) }, async () => {
  throw new Error("The kiln is out of gas.");
});

export default defineApp({}, { tools: router({ fire }) });
`,
        "package.json": `${JSON.stringify({ name: "kiln", private: true, type: "module", dependencies: { apps: version } }, null, 2)}\n`,
      },
    });
  });

const editSavedCalls = (local: LocalInstance, edit: string, tool: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    yield* local.down;
    yield* Effect.tryPromise(async () => {
      const database = await PGlite.create(
        path.join(path.dirname(local.apiKeyFile), "executor.pglite"),
      );
      await database.query(`update local_tool_calls set ${edit} where tool = $1`, [tool]);
      await database.close();
    });
    yield* local.up;
  });

const references = (web: Reviewer) =>
  web.read("open each listed call and read its reference", async (page) => {
    const found: string[] = [];
    for (const listed of await calls(page).getByRole("listitem").all()) {
      await listed.getByRole("button", { name: /^add /u }).click();
      found.push(await listed.getByText(/^call_[0-9a-z]{14}$/u).innerText());
    }
    return found;
  });

journey(choices, ({ local, web }) =>
  Effect.gen(function* () {
    yield* signInTo(web, local, "/activity");
    yield* web.act("see that there are no calls yet", (page) =>
      page.getByRole("main").getByRole("link", { name: "Connect an agent" }).waitFor(),
    );
    yield* web.checkpoint("no-calls");
    yield* openFilters(web);
    const entries = yield* web.read("read the filters in order", (page) =>
      page.getByRole("menuitem").allInnerTexts(),
    );
    const names = entries.map((entry) => entry.trim().split("\n")[0]?.trim() ?? "");
    expect(names[names.findIndex((name) => name.startsWith("Status")) + 1]).toMatch(/^Kind/u);
    yield* openKind(web);
    const offered = yield* web.read("read Kind's choices in order", (page) =>
      page.getByRole("menuitemradio").allInnerTexts(),
    );
    expect(offered.map((choice) => choice.trim())).toEqual([
      "All kinds",
      "Reads only",
      "Can make changes",
    ]);
    const tree = yield* web.checkpoint("choices");
    expect(tree).toContain('menuitemradio "All kinds" [checked]');
    expect(tree.match(/menuitemradio "[^"]*" \[checked\]/gu)).toHaveLength(1);
  }),
);

journey(changes, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    const made = [read, change, "fire", "confirm"];
    yield* addTally(cli);
    yield* addKiln(cli);
    yield* callTally(mcp, read);
    yield* callTally(mcp, change);
    yield* mcp.call("call", { calls: [{ path: "tools.kiln.fire", input: {} }] });
    const asked = yield* callTally(mcp, "confirm").pipe(
      Effect.flatMap((answered) => Schema.decodeUnknownEffect(Linked)(answered.raw)),
    );
    yield* openLink(web, local, asked.approvalUrl);
    yield* answer(web, "Decline");
    yield* mcp.call("resume", { requestId: asked.requestId });
    yield* visit(web, "/activity");
    yield* seeCalls(web, made);
    const before = yield* web.checkpoint("every-call");
    expect(before).toMatch(/button "fire write Kiln[^"]*Failed/u);
    expect(before).toMatch(/button "confirm write Tally[^"]*Denied/u);
    yield* chooseKind(web, "Can make changes");
    yield* seeChip(web, "Can make changes");
    const filtered = yield* web.checkpoint("changes");
    expect(filtered).toContain('button "Filter, 1 applied"');
    expect(filtered).toContain("3 tool calls in the last 7 days");
    expect(filtered).toMatch(/button "add write Tally[^"]*Succeeded/u);
    expect(filtered).toMatch(/button "fire write Kiln[^"]*Failed/u);
    expect(filtered).toMatch(/button "confirm write Tally[^"]*Denied/u);
    expect(filtered).not.toContain(`button "${read} `);
    expect(yield* shown(web, made)).toEqual({
      listed: [change, "fire", "confirm"],
      rows: 3,
      chips: 1,
      kind: "mutation",
    });
    yield* web.act("press the chip", (page) => chip(page, "Can make changes").click());
    yield* seeCalls(web, made);
    expect(yield* shown(web, made)).toEqual(unfiltered(made));
    yield* chooseKind(web, "Can make changes");
    yield* seeChip(web, "Can make changes");
    yield* openFilters(web);
    yield* web.act("choose Clear filters", (page) =>
      page.getByRole("menuitem", { name: "Clear filters" }).click(),
    );
    yield* seeCalls(web, made);
    const cleared = yield* web.checkpoint("cleared");
    expect(cleared).toContain('button "Filter"');
    expect(cleared).toContain("4 tool calls in the last 7 days");
    expect(yield* shown(web, made)).toEqual(unfiltered(made));
  }),
);

journey(reads, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    const made = [read, change, unknown];
    yield* addTally(cli);
    yield* callTally(mcp, read);
    yield* callTally(mcp, change);
    yield* callTally(mcp, unknown);
    yield* editSavedCalls(local, "kind = null", unknown);
    yield* signInTo(web, local, "/activity");
    yield* seeCalls(web, made);
    const before = yield* web.checkpoint("every-call");
    expect(before).toContain(`button "${unknown} Tally`);
    yield* chooseKind(web, "Reads only");
    yield* seeChip(web, "Reads only");
    const filtered = yield* web.checkpoint("reads");
    expect(filtered).toContain('button "Filter, 1 applied"');
    expect(filtered).toContain(`button "${read} Tally`);
    expect(filtered).not.toContain(" write ");
    const onlyTheRead = { listed: [read], rows: 1, chips: 1, kind: "query" };
    expect(yield* shown(web, made)).toEqual(onlyTheRead);
    yield* web.act("reload the page", (page) => page.reload());
    yield* seeChip(web, "Reads only");
    yield* web.act("see the read again", (page) => row(page, read).waitFor());
    expect(yield* shown(web, made)).toEqual(onlyTheRead);
    yield* chooseKind(web, "All kinds");
    yield* seeCalls(web, made);
    expect(yield* shown(web, made)).toEqual(unfiltered(made));
    yield* visit(web, "/activity?kind=mutation");
    yield* seeChip(web, "Can make changes");
    const linked = yield* web.checkpoint("link");
    expect(linked).toContain('button "Filter, 1 applied"');
    expect(linked).toContain(`button "${change} write Tally`);
    expect(yield* shown(web, made)).toEqual({
      listed: [change],
      rows: 1,
      chips: 1,
      kind: "mutation",
    });
    yield* visit(web, "/activity?kind=everything");
    yield* seeCalls(web, made);
    expect(yield* shown(web, made)).toMatchObject({ listed: made, rows: 3, chips: 0 });
    const problems = yield* web.read("look for a filter or an error", async (page) => ({
      unfiltered: await page.getByRole("button", { name: "Filter", exact: true }).count(),
      alerts: await page.getByRole("alert").count(),
    }));
    expect(problems).toEqual({ unfiltered: 1, alerts: 0 });
  }),
);

journey(reference, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addTally(cli);
    yield* callTally(mcp, change);
    yield* callTally(mcp, read);
    yield* signInTo(web, local, "/activity");
    yield* seeCalls(web, [read, change]);
    yield* web.act("open the change's details", (page) => row(page, change).click());
    const copied = yield* web.read("read the change's reference", (page) =>
      page.getByText(/^call_[0-9a-z]{14}$/u).innerText(),
    );
    yield* visit(web, "/activity?kind=query");
    yield* web.act("see the read", (page) => row(page, read).waitFor());
    const filtered = yield* web.checkpoint("reads");
    expect(filtered).toContain('button "Remove filter Kind: Reads only"');
    expect(filtered).not.toContain(`button "${change} `);
    yield* web.act("paste the reference", (page) =>
      page.getByRole("textbox", { name: "Search or paste a reference" }).fill(copied),
    );
    yield* web.act("see one call with this reference", (page) =>
      page.getByText("1 tool call with this reference").waitFor(),
    );
    const found = yield* web.checkpoint("found");
    expect(found).toContain(`button "${change} write Tally`);
    expect(found).toContain("Filters do not apply to a reference.");
    expect(found).not.toContain("Remove filter");
    expect(found).not.toContain(`button "${read} `);
  }),
);

journey(older, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addNotebook(cli, { name: "Notebook", deploy: true, account: false });
    yield* addTally(cli);
    yield* mcp.call("execute", {
      code: "for (let made = 0; made < 52; made++) { await tools.tally.add({}); if (made % 20 === 0) await tools.tally.count({}); } return 52;",
    });
    yield* askToRecord(mcp, "Water the plants");
    yield* signInTo(web, local, "/activity?kind=mutation");
    yield* web.act("see a change", (page) => row(page, change).first().waitFor());
    yield* openFilters(web);
    yield* web.act("filter by the Tally app", async (page) => {
      await page.getByRole("menuitem", { name: /^App/u }).click();
      await page.getByRole("menuitemradio", { name: "Tally" }).click();
    });
    yield* web.act("see the Tally chip", (page) =>
      page.getByRole("button", { name: "Remove filter App: Tally" }).waitFor(),
    );
    yield* web.act("see that older calls can be loaded", (page) =>
      page.getByRole("button", { name: "Load more tool calls" }).waitFor(),
    );
    const first = yield* web.checkpoint("first-page");
    expect(first).toContain('button "Filter, 2 applied"');
    expect(first).toContain("52 tool calls in the last 7 days");
    expect(first.match(/button "add write Tally/gu)).toHaveLength(50);
    yield* web.act("choose Load more", (page) =>
      page.getByRole("button", { name: "Load more tool calls" }).click(),
    );
    yield* web.act("see every older call", (page) =>
      page.getByRole("button", { name: "Load more tool calls" }).waitFor({ state: "detached" }),
    );
    const all = yield* web.checkpoint("all");
    expect(all).toContain("52 tool calls in the last 7 days");
    expect(all.match(/button "add write Tally/gu)).toHaveLength(52);
    const listed = yield* references(web);
    expect(listed).toHaveLength(52);
    expect(new Set(listed).size).toBe(52);
  }),
);

journey(range, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addTally(cli);
    yield* callTally(mcp, change);
    yield* callTally(mcp, read);
    yield* callTally(mcp, "confirm");
    yield* editSavedCalls(local, "started_at = started_at - interval '2 days'", change);
    yield* signInTo(web, local, "/activity?kind=mutation");
    yield* web.act("see both changes", async (page) => {
      await row(page, change).waitFor();
      await row(page, "confirm").waitFor();
    });
    const week = yield* web.checkpoint("week");
    expect(week).toContain("2 tool calls in the last 7 days");
    expect(week).not.toContain(`button "${read} `);
    yield* openFilters(web);
    yield* web.act("choose the last 24 hours", async (page) => {
      await page.getByRole("menuitem", { name: /^Time range/u }).click();
      await page.getByRole("menuitemradio", { name: "Last 24 hours" }).click();
    });
    yield* web.act("see the older change disappear", (page) =>
      row(page, change).waitFor({ state: "detached" }),
    );
    const day = yield* web.checkpoint("day");
    expect(day).toContain("1 tool call in the last 24 hours");
    expect(day).toContain('button "confirm write Tally');
    expect(day).toContain('button "Remove filter Kind: Can make changes"');
  }),
);
