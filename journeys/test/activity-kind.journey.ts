import { expect } from "@effect/vitest";
import { Effect } from "effect";
import { journey } from "../src/implementation/harness.ts";
import { filterKind } from "../src/journeys/activity-kind.ts";
import { callRow as row } from "./support/hosted-pages.ts";
import { addTally } from "./support/notebook.ts";

journey(filterKind, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addTally(cli);
    yield* mcp.call("call", { calls: [{ path: "tools.tally.add", input: {} }] });
    yield* mcp.call("call", { calls: [{ path: "tools.tally.count", input: {} }] });
    yield* web.signIn(yield* local.signInLink);
    yield* web.act("open Activity from the sidebar", (page) =>
      page.getByRole("navigation").getByRole("link", { name: "Activity" }).click(),
    );
    yield* web.act("see both calls", async (page) => {
      await page.getByRole("heading", { level: 1, name: "Activity" }).waitFor();
      await row(page, "add").waitFor();
      await row(page, "count").waitFor();
    });

    yield* web.act("open the Kind filter", async (page) => {
      await page.getByRole("button", { name: "Filter" }).click();
      await page.getByRole("menuitem", { name: /^Kind/u }).click();
      await page.getByRole("menuitemradio", { name: "Can make changes" }).waitFor();
    });
    const choices = yield* web.checkpoint("choices");
    expect(choices).toContain('menuitemradio "All kinds"');
    expect(choices).toContain('menuitemradio "Reads only"');
    expect(choices).toContain('menuitemradio "Can make changes"');
    expect(choices.match(/menuitemradio "/gu)?.length).toBe(3);

    yield* web.act("choose Can make changes", (page) =>
      page.getByRole("menuitemradio", { name: "Can make changes" }).click(),
    );
    yield* web.act("see only the call that can make changes", async (page) => {
      await page.getByRole("button", { name: /^Remove filter /u }).waitFor();
      await row(page, "count").waitFor({ state: "detached" });
    });
    const changes = yield* web.checkpoint("changes");
    expect(changes).toMatch(/button "add /u);
    expect(changes).not.toMatch(/button "count /u);

    yield* web.act("reload the page", async (page) => {
      expect(new URL(page.url()).searchParams.get("kind")).toBe("mutation");
      await page.reload();
      await page.getByRole("heading", { level: 1, name: "Activity" }).waitFor();
      await row(page, "add").waitFor();
    });
    const reloaded = yield* web.checkpoint("reloaded");
    expect(reloaded).toContain('button "Remove filter Kind: Can make changes"');
    expect(reloaded).toContain('button "Filter, 1 applied"');
    expect(reloaded).toMatch(/button "add /u);
    expect(reloaded).not.toMatch(/button "count /u);

    yield* web.act("choose Reads only", async (page) => {
      await page
        .getByRole("button", { name: /^Filter/u })
        .first()
        .click();
      await page.getByRole("menuitem", { name: /^Kind/u }).click();
      await page.getByRole("menuitemradio", { name: "Reads only" }).click();
    });
    yield* web.act("see only the call that reads", async (page) => {
      await row(page, "count").waitFor();
      await row(page, "add").waitFor({ state: "detached" });
      expect(new URL(page.url()).searchParams.get("kind")).toBe("query");
    });
    const reads = yield* web.checkpoint("reads");
    expect(reads).toMatch(/button "count /u);
    expect(reads).not.toMatch(/button "add /u);

    yield* web.act("remove the Kind chip", (page) =>
      page.getByRole("button", { name: "Remove filter Kind: Reads only" }).click(),
    );
    yield* web.act("see every kind again", async (page) => {
      await row(page, "add").waitFor();
      await row(page, "count").waitFor();
    });
    const removed = yield* web.checkpoint("removed");
    expect(removed).toMatch(/button "add /u);
    expect(removed).toMatch(/button "count /u);
    expect(removed).not.toContain("Remove filter Kind");
    expect(removed).toContain('button "Filter"');
  }),
);
