import type { Journey } from "../contracts/journey.ts";

export const filterKind = {
  id: "activity-kind.filter-kind",
  feature: "activity.tool-calls",
  surface: "local-web",
  title: "Filter Local's Activity by Kind, reload it, then remove the filter",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-kind"],
  checkpoints: [
    {
      id: "choices",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC1: Kind offers All kinds, Reads only and Can make changes",
    },
    {
      id: "changes",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC2: Can make changes lists only calls whose recorded kind is mutation",
    },
    {
      id: "reloaded",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC3: Reloading the page keeps the Kind: Can make changes chip and the badge",
    },
    {
      id: "reads",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC2: Reads only lists only calls whose recorded kind is query",
    },
    {
      id: "removed",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC3: Removing the Kind chip lists every kind again",
    },
  ],
} as const satisfies Journey;
