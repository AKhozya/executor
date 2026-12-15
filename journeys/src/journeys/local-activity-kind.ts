import type { Journey } from "../contracts/journey.ts";

export const filterKind = {
  id: "local-activity-kind.filter",
  feature: "activity.tool-calls",
  surface: "local-web",
  title: "Filter Local's Activity by kind to see only reads or only calls that can make changes",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-kind"],
  checkpoints: [
    {
      id: "menu",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC1: The Filter menu has a Kind row directly after Status that shows All kinds",
    },
    {
      id: "choices",
      behavior: "activity.tool-calls/filter-kind",
      caption:
        "AC1: Kind offers All kinds, Reads only and Can make changes, though only a read was made",
    },
    {
      id: "changes",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC2: Can make changes lists and counts only the calls with the write badge",
    },
    {
      id: "every-status",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC3: Can make changes lists succeeded, failed, denied and waiting calls",
    },
    {
      id: "chip",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC4: The chosen kind shows as a removable chip and counts as one applied filter",
    },
    {
      id: "chip-removed",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC4: Clicking the chip lists calls of every kind again",
    },
    {
      id: "reads",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC2: Reads only lists and counts only the reads",
    },
    {
      id: "reopened",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC5: Reloading the address with kind=query shows the same list and chip",
    },
    {
      id: "all-kinds",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC4: Choosing All kinds lists calls of every kind again",
    },
    {
      id: "linked",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC5: Opening an address with kind=mutation shows that list and chip",
    },
    {
      id: "combined",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC6: Can make changes with Status Failed lists only the failed write",
    },
    {
      id: "cleared",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC4: Clear filters lists calls of every kind again",
    },
    {
      id: "unknown-kind",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC5: An address with an unknown kind opens with no kind filter and no Kind chip",
    },
    {
      id: "reference",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC7: A call reference shows its call though its kind differs from the chosen kind",
    },
    {
      id: "first-page",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC6: Reads only shows the first page of reads and offers Load more",
    },
    {
      id: "all-reads",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC6: Load more adds only the older reads, none repeated",
    },
  ],
} as const satisfies Journey;
