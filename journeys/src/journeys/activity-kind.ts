import type { Journey } from "../contracts/journey.ts";

export const filterKind = {
  id: "activity-kind.filter-kind",
  feature: "activity.tool-calls",
  surface: "local-web",
  title: "Filter Local's Activity by kind of call, then remove and clear the filter",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-kind"],
  checkpoints: [
    {
      id: "kind-choices",
      behavior: "activity.tool-calls/filter-kind",
      caption:
        "AC4: The Kind filter offers All kinds, Reads only and Can make changes, with All kinds chosen",
    },
    {
      id: "can-make-changes",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC5: Can make changes lists only the calls marked write, and the count says so",
    },
    {
      id: "chip",
      behavior: "activity.tool-calls/filter-kind",
      caption:
        "AC6: A Kind: Can make changes chip is shown and the Filter button counts it as applied",
    },
    {
      id: "chip-removed",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC6: Removing the Kind chip lists calls of every kind again",
    },
    {
      id: "reads-only",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC5: Reads only lists only the read calls",
    },
    {
      id: "cleared",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC7: Clear filters in the Filters menu clears the Kind filter",
    },
    {
      id: "from-address",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC7: Opening Activity with kind=mutation in the address applies the Kind filter",
    },
    {
      id: "empty-cleared",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC7: Clear filters where no call matches clears the Kind filter too",
    },
    {
      id: "invalid-ignored",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC7: An unknown kind in the address is ignored and every call is listed",
    },
  ],
} as const satisfies Journey;
