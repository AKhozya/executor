import type { Journey } from "../contracts/journey.ts";

const feature = "activity.tool-calls";

export const writes = {
  id: "local-activity-kind.writes",
  feature,
  surface: "local-web",
  title: "A reviewer filters Activity to Write and sees only the calls that can make changes",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-kind"],
  checkpoints: [
    {
      id: "menu",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC1: The Filter menu lists Kind directly after Status, set to All kinds",
    },
    {
      id: "choices",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC1: Kind offers All kinds, Read, Write and Destructive, with All kinds selected",
    },
    {
      id: "write",
      behavior: "activity.tool-calls/filter-kind",
      caption:
        "AC2: Choosing Write leaves the three calls with the write badge, and the read is gone",
    },
    {
      id: "succeeded",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC7: Adding Status: Succeeded leaves only the writes that succeeded",
    },
  ],
} as const satisfies Journey;

export const link = {
  id: "local-activity-kind.link",
  feature,
  surface: "local-web",
  title: "A reviewer opens a link to destructive calls and sees only the erased note",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/kind-in-address"],
  checkpoints: [
    {
      id: "destructive",
      behavior: "activity.tool-calls/kind-in-address",
      caption: "AC6: The address with kind=destructive lists only the erase call under its chip",
    },
  ],
} as const satisfies Journey;

export const clear = {
  id: "local-activity-kind.clear",
  feature,
  surface: "local-web",
  title: "A reviewer looks for destructive calls, finds none, and goes back to every call",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/clear-kind"],
  checkpoints: [
    {
      id: "none",
      behavior: "activity.tool-calls/clear-kind",
      caption: "AC5: With no destructive calls, the page says No tool calls match",
    },
    {
      id: "cleared",
      behavior: "activity.tool-calls/clear-kind",
      caption: "AC5: Clear filters brings back both calls and removes the chip",
    },
  ],
} as const satisfies Journey;

export const loadMore = {
  id: "local-activity-kind.load-more",
  feature,
  surface: "local-web",
  title: "A reviewer loads more writes and sees no reads among them",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/load-more-of-kind"],
  checkpoints: [
    {
      id: "all-writes",
      behavior: "activity.tool-calls/load-more-of-kind",
      caption: "AC7: Load more tool calls adds the older writes and no reads",
    },
  ],
} as const satisfies Journey;
