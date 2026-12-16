import type { Journey } from "../contracts/journey.ts";

const feature = "activity.tool-calls";

export const choices = {
  id: "activity-kind.choices",
  feature,
  surface: "local-web",
  title: "A reviewer finds the Kind filter on Local's Activity before any call is logged",
  instance: "local",
  proves: ["activity.tool-calls/filter-local"],
  checkpoints: [
    {
      id: "no-calls",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC1: Activity has no calls yet and still offers Filter",
    },
    {
      id: "choices",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC1: Kind offers All kinds, Reads only and Can make changes, with All kinds chosen",
    },
  ],
} as const satisfies Journey;

export const changes = {
  id: "activity-kind.changes",
  feature,
  surface: "local-web",
  title: "A reviewer lists only the calls that can make changes, then every call again",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-local"],
  checkpoints: [
    {
      id: "every-call",
      behavior: "activity.tool-calls/filter-local",
      caption:
        "AC2: Before filtering, Activity lists a read and a succeeded, a failed and a denied change",
    },
    {
      id: "changes",
      behavior: "activity.tool-calls/filter-local",
      caption:
        "AC2: Can make changes lists all three changes, each marked write, and hides the read",
    },
    {
      id: "cleared",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC4: With the kind filter removed, Activity lists all four calls again",
    },
  ],
} as const satisfies Journey;

export const reads = {
  id: "activity-kind.reads",
  feature,
  surface: "local-web",
  title: "A reviewer lists only the reads, then opens a link to the changes",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-local"],
  checkpoints: [
    {
      id: "every-call",
      behavior: "activity.tool-calls/filter-local",
      caption:
        "AC3: Under All kinds, Activity lists a read, a change and a call with no recorded kind",
    },
    {
      id: "reads",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC3: Reads only lists only the read, and no row is marked write",
    },
    {
      id: "link",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC6: A link to the changes opens with only the change listed and its chip shown",
    },
  ],
} as const satisfies Journey;

export const reference = {
  id: "activity-kind.reference",
  feature,
  surface: "local-web",
  title: "A reviewer listing only reads pastes a change's reference and sees that change",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-local"],
  checkpoints: [
    {
      id: "reads",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC7: With Reads only applied, the change is not listed",
    },
    {
      id: "found",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC7: The pasted reference shows the change and says filters do not apply to it",
    },
  ],
} as const satisfies Journey;

export const older = {
  id: "activity-kind.older",
  feature,
  surface: "local-web",
  title: "A reviewer narrows Activity to one app's changes and loads the older ones",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-local", "activity.tool-calls/load-more"],
  checkpoints: [
    {
      id: "first-page",
      behavior: "activity.tool-calls/filter-local",
      caption:
        "AC5: With a kind and an app applied, only that app's changes are listed and counted",
    },
    {
      id: "all",
      behavior: "activity.tool-calls/load-more",
      caption: "AC5: Load more adds only the app's older changes",
    },
  ],
} as const satisfies Journey;

export const range = {
  id: "activity-kind.range",
  feature,
  surface: "local-web",
  title: "A reviewer narrows the changes to the last 24 hours and an older change disappears",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-local"],
  checkpoints: [
    {
      id: "week",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC2: Can make changes lists both changes of the last 7 days and not the read",
    },
    {
      id: "day",
      behavior: "activity.tool-calls/filter-local",
      caption: "AC2: Narrowed to the last 24 hours, only today's change is listed",
    },
  ],
} as const satisfies Journey;
