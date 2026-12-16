import { expect } from "@effect/vitest";
import type { BrowserDriver, CliDriver, LocalInstance, McpDriver, Page } from "@executor-js/lab";
import { Effect } from "effect";
import { journey } from "../src/implementation/harness.ts";
import { changes, link } from "../src/journeys/kind-filter.ts";
import { callRow as row } from "./support/hosted-pages.ts";
import { addTally } from "./support/notebook.ts";

type Person = Pick<BrowserDriver, "act" | "read" | "signIn">;

const readAndWrite = (cli: CliDriver, mcp: McpDriver) =>
  Effect.gen(function* () {
    yield* addTally(cli);
    yield* mcp.call("call", { calls: [{ path: "tools.tally.count", input: {} }] });
    yield* mcp.call("call", { calls: [{ path: "tools.tally.add", input: {} }] });
  });

const signIn = (web: Person, local: LocalInstance) =>
  Effect.gen(function* () {
    yield* web.signIn(yield* local.signInLink);
    yield* web.act("see the Apps page", (page) =>
      page.getByRole("heading", { level: 1, name: /^Apps/u }).waitFor(),
    );
  });

const openActivity = (web: Person, address: string) =>
  web.act(`open ${address}`, async (page) => {
    await page.goto(new URL(address, page.url()).href);
    await page.getByRole("heading", { level: 1, name: "Activity" }).waitFor();
  });

const seeBoth = (web: Person) =>
  web.act("see the read and the write", async (page) => {
    await row(page, "count").waitFor();
    await row(page, "add").waitFor();
  });

const openFilter = (page: Page) =>
  page
    .getByRole("button", { name: /^Filter/u })
    .first()
    .click();

const choose = (web: Person, filter: string, choice: string) =>
  web.act(`choose ${filter}: ${choice}`, async (page) => {
    await openFilter(page);
    await page.getByRole("menuitem", { name: new RegExp(`^${filter}`, "u") }).click();
    await page.getByRole("menuitemradio", { name: choice, exact: true }).click();
  });

const chip = (page: Page, kind: string) =>
  page.getByRole("button", { name: `Remove filter Kind: ${kind}`, exact: true });

const seeKind = (web: Person, kind: string, value: string, listed: string, hidden: string) =>
  web.act(`see only ${kind}`, async (page) => {
    await chip(page, kind).waitFor();
    await page.waitForURL((url) => url.searchParams.get("kind") === value);
    await row(page, listed).waitFor();
    await row(page, hidden).waitFor({ state: "detached" });
  });

const seeNoKind = (web: Person) =>
  Effect.gen(function* () {
    yield* web.act("see no kind in the address", (page) =>
      page.waitForURL((url) => !url.searchParams.has("kind")),
    );
    yield* web.act("see no filter applied", (page) =>
      page.getByRole("button", { name: "Filter", exact: true }).waitFor(),
    );
    yield* seeBoth(web);
  });

journey(changes, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* readAndWrite(cli, mcp);
    yield* signIn(web, local);
    yield* openActivity(web, "/activity");
    yield* seeBoth(web);
    expect(yield* web.checkpoint("every-call")).toContain("2 tool calls in the last 7 days");

    yield* web.act("open Filter and see Kind", async (page) => {
      await openFilter(page);
      await page.getByRole("menuitem", { name: /^Kind/u }).waitFor();
    });
    const filters = yield* web.read("read the filters", (page) =>
      page.getByRole("menuitem").allTextContents(),
    );
    const status = filters.findIndex((text) => text.startsWith("Status"));
    expect(filters[status + 1]).toMatch(/^Kind\s*All kinds$/u);
    yield* web.act("open Kind", async (page) => {
      await page.getByRole("menuitem", { name: /^Kind/u }).click();
      await page
        .getByRole("menuitemradio", { name: "All kinds", exact: true, checked: true })
        .waitFor();
    });
    const kinds = yield* web.read("read the kinds", (page) =>
      page.getByRole("menuitemradio").allTextContents(),
    );
    expect(kinds).toEqual(["All kinds", "Reads only", "Can make changes"]);
    yield* web.checkpoint("choices");

    yield* web.act("choose Can make changes", (page) =>
      page.getByRole("menuitemradio", { name: "Can make changes", exact: true }).click(),
    );
    yield* seeKind(web, "Can make changes", "mutation", "add", "count");
    const onlyChanges = yield* web.checkpoint("changes");
    expect(onlyChanges).toContain("1 tool call in the last 7 days");
    expect(onlyChanges).toContain('button "Filter, 1 applied"');

    yield* choose(web, "Kind", "Reads only");
    yield* seeKind(web, "Reads only", "query", "count", "add");
    yield* web.act("see the other kind replaced", (page) =>
      chip(page, "Can make changes").waitFor({ state: "detached" }),
    );
    yield* choose(web, "Status", "Failed");
    yield* web.act("see that nothing matches", (page) =>
      page.getByText("No tool calls match", { exact: true }).waitFor(),
    );
    expect(yield* web.checkpoint("none-match")).toContain('button "Filter, 2 applied"');

    yield* web.act("clear the filters", async (page) => {
      await openFilter(page);
      await page.getByRole("menuitem", { name: "Clear filters" }).click();
    });
    yield* seeNoKind(web);
    expect(yield* web.checkpoint("cleared")).not.toContain("Remove filter");
  }),
);

journey(link, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* readAndWrite(cli, mcp);
    yield* signIn(web, local);
    yield* openActivity(web, "/activity?kind=everything");
    yield* seeBoth(web);
    const unknown = yield* web.checkpoint("unknown-kind");
    expect(unknown).toContain("2 tool calls in the last 7 days");
    expect(unknown).not.toContain("Remove filter");

    yield* openActivity(web, "/activity?kind=query");
    yield* seeKind(web, "Reads only", "query", "count", "add");
    expect(yield* web.checkpoint("reads")).toContain("1 tool call in the last 7 days");

    yield* web.act("remove the filter", (page) => chip(page, "Reads only").click());
    yield* seeNoKind(web);
    yield* choose(web, "Kind", "Can make changes");
    yield* seeKind(web, "Can make changes", "mutation", "add", "count");
    yield* web.act("reload Activity", (page) => page.reload());
    yield* seeKind(web, "Can make changes", "mutation", "add", "count");

    yield* web.act("open the write's details", (page) => row(page, "add").click());
    const details = yield* web.read("read the write's reference", (page) =>
      page.getByRole("region", { name: /^Details of call_/u }).getAttribute("aria-label"),
    );
    const reference = (details ?? "").replace("Details of ", "");
    yield* choose(web, "Kind", "All kinds");
    yield* seeNoKind(web);
    yield* openActivity(web, `/activity?kind=query&q=${reference}`);
    yield* web.act("see the write whatever its kind", async (page) => {
      await row(page, "add").waitFor();
      await page.getByText("Filters do not apply to a reference.", { exact: true }).waitFor();
    });
  }),
);
