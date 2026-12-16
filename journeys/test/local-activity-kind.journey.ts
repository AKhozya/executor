import { expect } from "@effect/vitest";
import { Effect } from "effect";
import { journey } from "../src/implementation/harness.ts";
import { review } from "../src/journeys/local-activity-kind.ts";
import { callRow as row } from "./support/hosted-pages.ts";
import { addTally } from "./support/notebook.ts";

type Page = Parameters<typeof row>[0];

const chip = (page: Page, choice: string) =>
  page.getByRole("button", { name: `Remove filter Kind: ${choice}`, exact: true });

const openActivity = (page: Page, search: string) =>
  page.goto(new URL(`/activity${search}`, page.url()).href);

const openFilters = (page: Page) =>
  page
    .getByRole("button", { name: /^Filter/u })
    .first()
    .click();

const openKinds = async (page: Page) => {
  await page.getByRole("menuitem", { name: /^Kind/u }).click();
  await page.getByRole("menuitemradio", { name: "All kinds" }).waitFor();
};

const bothCalls = async (page: Page) => {
  await row(page, "count").waitFor();
  await row(page, "add").waitFor();
};

const onlyCall = async (page: Page, listed: string, hidden: string) => {
  await row(page, listed).waitFor();
  await row(page, hidden).waitFor({ state: "detached" });
};

const kindInAddress = (page: Page) => Promise.resolve(new URL(page.url()).searchParams.get("kind"));

journey(review, ({ local, cli, mcp, web }) =>
  Effect.gen(function* () {
    yield* addTally(cli);
    yield* mcp.call("call", { calls: [{ path: "tools.tally.count", input: {} }] });
    yield* mcp.call("call", { calls: [{ path: "tools.tally.add", input: {} }] });
    yield* web.signIn(yield* local.signInLink);
    yield* web.act("open Activity", (page) => openActivity(page, ""));
    yield* web.act("see the read and the write", bothCalls);
    const every = yield* web.checkpoint("every-call");
    expect(every).toContain('button "add write Tally');
    expect(every).toContain('button "count Tally');

    yield* web.act("open the filters", openFilters);
    yield* web.act("see the Kind filter", (page) =>
      page.getByRole("menuitem", { name: /^Kind/u }).waitFor(),
    );
    const filters = yield* web.read("read the filters", (page) =>
      page.getByRole("menuitem").allTextContents(),
    );
    const status = filters.findIndex((name) => name.startsWith("Status"));
    expect(filters[status + 1]).toMatch(/^Kind\s*All kinds$/u);
    yield* web.act("open the Kind filter", openKinds);
    const kinds = yield* web.read("read the kinds", (page) =>
      page.getByRole("menuitemradio").allTextContents(),
    );
    expect(kinds.map((kind) => kind.trim())).toEqual([
      "All kinds",
      "Reads only",
      "Can make changes",
    ]);
    const choices = yield* web.checkpoint("choices");
    expect(choices).toMatch(/menuitemradio "All kinds" \[checked\]/u);
    expect(choices).not.toContain("Loading choices");

    yield* web.act("choose Can make changes", (page) =>
      page.getByRole("menuitemradio", { name: "Can make changes" }).click(),
    );
    yield* web.act("see only the write", async (page) => {
      await chip(page, "Can make changes").waitFor();
      await onlyCall(page, "add", "count");
    });
    const writes = yield* web.checkpoint("writes");
    expect(writes).toContain('button "Filter, 1 applied"');
    expect(writes).toContain("1 tool call in the last 7 days");
    expect(writes).toContain('button "add write Tally');
    expect(yield* web.read("read the address", kindInAddress)).toBe("mutation");
    yield* web.act("reload the filtered page", (page) => page.reload());
    yield* web.act("see only the write again", async (page) => {
      await chip(page, "Can make changes").waitFor();
      await onlyCall(page, "add", "count");
    });
    yield* web.act("open the write's details", (page) => row(page, "add").click());
    const details = yield* web.read("read the write's reference", (page) =>
      page.getByRole("region", { name: /^Details of call_/u }).getAttribute("aria-label"),
    );
    const reference = (details ?? "").replace("Details of ", "");
    yield* web.act("remove the filter with its chip", (page) =>
      chip(page, "Can make changes").click(),
    );
    yield* web.act("see both calls again", bothCalls);
    expect(yield* web.read("read the address", kindInAddress)).toBeNull();

    yield* web.act("open the address of the reads", (page) => openActivity(page, "?kind=query"));
    yield* web.act("see only the read", async (page) => {
      await chip(page, "Reads only").waitFor();
      await onlyCall(page, "count", "add");
    });
    const reads = yield* web.checkpoint("reads");
    expect(reads).toContain('button "Filter, 1 applied"');
    expect(reads).not.toContain("write Tally");

    yield* web.act("search for the write's reference", (page) =>
      page.getByRole("textbox", { name: "Search or paste a reference" }).fill(reference),
    );
    yield* web.act("see the write", async (page) => {
      await page.getByText("Filters do not apply to a reference.").waitFor();
      await row(page, "add").waitFor();
    });
    const found = yield* web.checkpoint("reference");
    expect(found).toContain("1 tool call with this reference");
    expect(found).not.toContain("Remove filter");

    yield* web.act("open the reads that failed", (page) =>
      openActivity(page, "?kind=query&status=failed"),
    );
    yield* web.act("see that nothing matches", (page) =>
      page.getByRole("main").getByRole("button", { name: "Clear filters" }).waitFor(),
    );
    const none = yield* web.checkpoint("no-match");
    expect(none).toContain("No tool calls match");
    expect(none).toContain("0 tool calls in the last 7 days");
    yield* web.act("clear the filters", (page) =>
      page.getByRole("main").getByRole("button", { name: "Clear filters" }).click(),
    );
    yield* web.act("see both calls after clearing", bothCalls);
    expect(yield* web.read("read the address", kindInAddress)).toBeNull();

    yield* web.act("open the reads once more", (page) => openActivity(page, "?kind=query"));
    yield* web.act("see only the read once more", (page) => onlyCall(page, "count", "add"));
    yield* web.act("choose All kinds", async (page) => {
      await openFilters(page);
      await openKinds(page);
      await page.getByRole("menuitemradio", { name: "All kinds" }).click();
    });
    yield* web.act("see both calls under All kinds", bothCalls);
    expect(yield* web.read("read the address", kindInAddress)).toBeNull();

    yield* web.act("open an address with an unknown kind", (page) =>
      openActivity(page, "?kind=other"),
    );
    yield* web.act("see both calls for the unknown kind", bothCalls);
    const problems = yield* web.read("count chips and alerts", async (page) => ({
      chips: await page.getByRole("button", { name: /^Remove filter /u }).count(),
      alerts: await page.getByRole("main").getByRole("alert").count(),
    }));
    expect(problems).toEqual({ chips: 0, alerts: 0 });
  }),
);
