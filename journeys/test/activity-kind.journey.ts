import { expect } from "@effect/vitest";
import type { McpDriver } from "@executor-js/lab";
import { Effect } from "effect";
import { journey } from "../src/implementation/harness.ts";
import { filterKind } from "../src/journeys/activity-kind.ts";
import { callRow as row } from "./support/hosted-pages.ts";
import { addNotebook, addTally } from "./support/notebook.ts";

const call = (mcp: McpDriver, path: string, input: object) =>
  mcp.call("call", { calls: [{ path, input }] });

journey(filterKind, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addNotebook(cli, { name: "Notebook", deploy: true, account: false });
    yield* addTally(cli);
    yield* call(mcp, "tools.notebook.double", { value: 1 });
    yield* call(mcp, "tools.tally.add", {});
    yield* call(mcp, "tools.tally.count", {});
    yield* web.signIn(yield* local.signInLink);
    yield* web.act("open Activity from the sidebar", (page) =>
      page.getByRole("navigation").getByRole("link", { name: "Activity" }).click(),
    );
    yield* web.act("see every call", async (page) => {
      await row(page, "double").waitFor();
      await row(page, "add").waitFor();
      await row(page, "count").waitFor();
    });
    const kindParam = () =>
      web.read("read the Activity address", async (page) =>
        new URL(page.url()).searchParams.get("kind"),
      );

    yield* web.act("open the Kind filter", async (page) => {
      await page.getByRole("button", { name: "Filter" }).click();
      await page.getByRole("menuitem", { name: /^Kind/u }).click();
      await page.getByRole("menuitemradio", { name: "All kinds" }).waitFor();
    });
    const choices = yield* web.checkpoint("kind-choices");
    expect(choices).toContain('group "Kind"');
    expect(choices).toContain('menuitemradio "All kinds" [checked]');
    expect(choices).toContain('menuitemradio "Reads only"');
    expect(choices).toContain('menuitemradio "Can make changes"');
    expect(choices).not.toContain('menuitemradio "Reads only" [checked]');
    expect(choices).not.toContain('menuitemradio "Can make changes" [checked]');

    yield* web.act("choose Can make changes", (page) =>
      page.getByRole("menuitemradio", { name: "Can make changes" }).click(),
    );
    yield* web.act("see the Kind filter applied", (page) =>
      page.getByRole("button", { name: "Remove filter Kind: Can make changes" }).waitFor(),
    );
    expect(yield* kindParam()).toBe("mutation");
    const writes = yield* web.checkpoint("can-make-changes");
    expect(writes).toContain("add write Tally");
    expect(writes).not.toContain("double Notebook");
    expect(writes).not.toContain("count Tally");
    expect(writes).toContain("1 tool call");

    const chip = yield* web.checkpoint("chip");
    expect(chip).toContain('button "Remove filter Kind: Can make changes"');
    expect(chip).toContain('button "Filter, 1 applied"');

    yield* web.act("remove the Kind chip", (page) =>
      page.getByRole("button", { name: "Remove filter Kind: Can make changes" }).click(),
    );
    yield* web.act("see every kind again", async (page) => {
      await row(page, "double").waitFor();
      await page
        .getByRole("button", { name: "Remove filter Kind: Can make changes" })
        .waitFor({ state: "detached" });
    });
    expect(yield* kindParam()).toBeNull();
    const restored = yield* web.checkpoint("chip-removed");
    expect(restored).toContain("double Notebook");
    expect(restored).toContain("add write Tally");
    expect(restored).toContain("count Tally");
    expect(restored).not.toContain("Remove filter Kind");
    expect(restored).toContain("3 tool calls");

    yield* web.act("choose Reads only", async (page) => {
      await page.getByRole("button", { name: "Filter" }).click();
      await page.getByRole("menuitem", { name: /^Kind/u }).click();
      await page.getByRole("menuitemradio", { name: "Reads only" }).click();
    });
    yield* web.act("see reads only", (page) =>
      page.getByRole("button", { name: "Remove filter Kind: Reads only" }).waitFor(),
    );
    expect(yield* kindParam()).toBe("query");
    const reads = yield* web.checkpoint("reads-only");
    expect(reads).toContain("double Notebook");
    expect(reads).toContain("count Tally");
    expect(reads).not.toContain("add write Tally");
    expect(reads).toContain("2 tool calls");

    yield* web.act("clear the filters from the Filters menu", async (page) => {
      await page
        .getByRole("button", { name: /^Filter/u })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Clear filters" }).click();
    });
    yield* web.act("see every call again", async (page) => {
      await row(page, "add").waitFor();
      await page
        .getByRole("button", { name: "Remove filter Kind: Reads only" })
        .waitFor({ state: "detached" });
    });
    expect(yield* kindParam()).toBeNull();
    const cleared = yield* web.checkpoint("cleared");
    expect(cleared).toContain("add write Tally");
    expect(cleared).toContain("double Notebook");
    expect(cleared).not.toContain("Remove filter Kind");

    yield* web.act("open Activity at kind=mutation", (page) =>
      page.goto(new URL("/activity?kind=mutation", page.url()).href),
    );
    yield* web.act("see the Kind filter applied from the address", (page) =>
      page.getByRole("button", { name: "Remove filter Kind: Can make changes" }).waitFor(),
    );
    const fromAddress = yield* web.checkpoint("from-address");
    expect(fromAddress).toContain("add write Tally");
    expect(fromAddress).not.toContain("double Notebook");
    expect(fromAddress).toContain('button "Filter, 1 applied"');

    yield* web.act("open Activity where no call matches", (page) =>
      page.goto(new URL("/activity?kind=mutation&status=failed", page.url()).href),
    );
    yield* web.act("clear the filters from the empty results", async (page) => {
      await page.getByRole("main").getByRole("button", { name: "Clear filters" }).click();
      await row(page, "double").waitFor();
    });
    expect(yield* kindParam()).toBeNull();
    const emptyCleared = yield* web.checkpoint("empty-cleared");
    expect(emptyCleared).toContain("add write Tally");
    expect(emptyCleared).toContain("double Notebook");
    expect(emptyCleared).not.toContain("Remove filter");

    yield* web.act("open Activity with an unknown kind", (page) =>
      page.goto(new URL("/activity?kind=destructive", page.url()).href),
    );
    yield* web.act("see every call", async (page) => {
      await row(page, "double").waitFor();
      await row(page, "add").waitFor();
    });
    const invalid = yield* web.checkpoint("invalid-ignored");
    expect(invalid).toContain("double Notebook");
    expect(invalid).toContain("add write Tally");
    expect(invalid).toContain("count Tally");
    expect(invalid).not.toContain("Remove filter Kind");
    expect(invalid).toContain('button "Filter"');
  }),
);
