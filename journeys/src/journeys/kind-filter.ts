import type { Journey } from "../contracts/journey.ts";

const feature = "activity.tool-calls";

export const changes = {
  id: "kind-filter.changes",
  feature,
  surface: "local-web",
  title: "A reviewer lists only the calls that can make changes, then sees every call again",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/filter-kind-local"],
  checkpoints: [
    {
      id: "every-call",
      behavior: "activity.tool-calls/filter-kind-local",
      caption: "AC1: With no kind chosen, Activity lists the agent's read and its write",
    },
    {
      id: "choices",
      behavior: "activity.tool-calls/filter-kind-local",
      caption: "AC1: Kind offers All kinds, Reads only and Can make changes",
    },
    {
      id: "changes",
      behavior: "activity.tool-calls/filter-kind-local",
      caption: "AC2: Can make changes leaves only the write in the list",
    },
    {
      id: "none-match",
      behavior: "activity.tool-calls/filter-kind-local",
      caption: "AC5: Reads only together with Failed says that no tool calls match",
    },
    {
      id: "cleared",
      behavior: "activity.tool-calls/filter-kind-local",
      caption: "AC4: Clear filters brings back both the read and the write",
    },
  ],
} as const satisfies Journey;

export const link = {
  id: "kind-filter.link",
  feature,
  surface: "local-web",
  title: "A reviewer opens a link to Activity that shows only reads",
  instance: "local",
  agent: "browser",
  proves: ["activity.tool-calls/kind-link-local"],
  checkpoints: [
    {
      id: "unknown-kind",
      behavior: "activity.tool-calls/kind-link-local",
      caption: "AC6: A link with an unknown kind lists every call with no filter",
    },
    {
      id: "reads",
      behavior: "activity.tool-calls/kind-link-local",
      caption: "AC6: A link to reads only lists just the read and names the filter",
    },
  ],
} as const satisfies Journey;
