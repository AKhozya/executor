import type { Journey } from "../contracts/journey.ts";

const feature = "activity.tool-calls";

export const changes = {
  id: "activity-kind-filter.changes",
  feature,
  surface: "local-web",
  title: "A reviewer picks Can make changes in Activity and sees only the calls that can",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-local"],
  checkpoints: [
    {
      id: "every-kind",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC1: With no kind chosen, Activity lists the agent's call and shows no Kind chip",
    },
    {
      id: "choices",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC1: Kind follows Status and offers All kinds, Reads only and Can make changes",
    },
    {
      id: "can-make-changes",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC2: Can make changes lists the succeeded, failed and denied writes and no reads",
    },
    {
      id: "reads-only",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC3: Reads only shows its own chip, and the Filter button says one filter applies",
    },
  ],
} as const satisfies Journey;

export const sharedLink = {
  id: "activity-kind-filter.shared-link",
  feature,
  surface: "local-web",
  title: "A reviewer opens a link to the changes in Activity and narrows it to completed ones",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-local"],
  checkpoints: [
    {
      id: "opened",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC4: Opening a link with a kind lists only the writes, under a Kind chip",
    },
    {
      id: "completed",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC5: Adding Status Succeeded leaves out the failed write and the read",
    },
    {
      id: "none-match",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC5: When no call matches every filter, the page says so and offers Clear filters",
    },
    {
      id: "reference",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC5: A pasted reference shows its call even though the kind filter differs",
    },
  ],
} as const satisfies Journey;
