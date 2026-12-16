import type { Journey } from "../contracts/journey.ts";

export const review = {
  id: "local-activity-kind.review",
  feature: "activity.tool-calls",
  surface: "local-web",
  title: "A person reviews what their agent changed and sees only the writes, then only the reads",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-kind"],
  checkpoints: [
    {
      id: "every-call",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC2: With no kind chosen, Activity lists the agent's read and its write",
    },
    {
      id: "choices",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC1: The Kind filter offers All kinds, Reads only and Can make changes",
    },
    {
      id: "writes",
      behavior: "activity.tool-calls/filter-kind",
      caption:
        "AC5: Choosing Can make changes leaves only the write, under a chip that names the filter",
    },
    {
      id: "reads",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC6: Opening the address of the Reads only view shows only the read and its chip",
    },
    {
      id: "reference",
      behavior: "activity.tool-calls/filter-kind",
      caption:
        "AC7: Searching for the write's reference shows the write and says filters do not apply",
    },
    {
      id: "no-match",
      behavior: "activity.tool-calls/filter-kind",
      caption: "AC4: When no read has failed, Activity says no tool calls match",
    },
  ],
} as const satisfies Journey;
