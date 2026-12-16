import type { Feature } from "../../contracts/feature.ts";
import {
  hosted,
  hostedApi,
  http,
  orgApi,
  orgRoute,
  reach,
  route,
} from "../../implementation/build.ts";

export const feature: Feature = {
  id: "activity.tool-calls",
  title: "Activity",
  summary:
    "Look through the tool calls made through Executor: who made them, through which agent and app, and how each ended.",
  reaches: [
    reach(
      "local-web",
      ["Sidebar", "Activity", "Filters"],
      [
        route("/activity"),
        http("GET", "/dashboard/api/tool-calls"),
        http("GET", "/dashboard/api/tool-calls/filters"),
      ],
    ),
    ...hosted(
      ["Sidebar", "Activity", "Filters"],
      [orgRoute("/activity"), orgApi("GET", "/tool-calls"), orgApi("GET", "/tool-calls/filters")],
    ),
    ...hostedApi(
      ["Call the organization's HTTP API with a token"],
      [orgApi("GET", "/tool-calls"), orgApi("GET", "/tool-calls/filters")],
    ),
  ],
  behaviors: [
    {
      id: "list",
      outcome: "works",
      observed:
        "Activity lists tool calls with the tool, app, who called it, when it started, how long it took, and its status.",
      proof: "A call made by an agent appears at the top with status Succeeded or Failed.",
      surfaces: ["local-web", "cloud-web", "self-host-web"],
    },
    {
      id: "filter",
      outcome: "works",
      observed:
        "Filters by Member, App, Status, Agent, Connection and Time range narrow the list; Clear filters restores it.",
      proof: "Every listed call matches the chosen filters.",
      surfaces: ["cloud-web", "self-host-web"],
    },
    {
      id: "filter-local",
      outcome: "works",
      observed:
        "On Local, filters by App, Status, Agent, Connection and Time range narrow the list; Clear filters restores it. Local has one person, so there is no Member filter.",
      proof: "Every listed call matches the chosen filters.",
      surfaces: ["local-web"],
    },
    {
      id: "statuses",
      outcome: "works",
      observed: "Each call shows Succeeded, Failed, Needs approval, Denied or Expired.",
      proof: "A declined approval appears as Denied.",
      surfaces: ["local-web", "cloud-web", "self-host-web"],
    },
    {
      id: "find-by-reference",
      outcome: "works",
      observed:
        "Searching for a call reference from the tool runner shows that call; filters do not apply to a reference.",
      proof: "The call shown has the copied reference.",
      surfaces: ["cloud-web", "self-host-web"],
    },
    {
      id: "load-more",
      outcome: "works",
      observed: "Load more tool calls adds older calls to the list.",
      proof: "No call repeats after loading more.",
      surfaces: ["local-web", "cloud-web", "self-host-web"],
    },
    {
      id: "empty",
      outcome: "works",
      observed: "With no calls yet, the page offers Connect an agent.",
      proof: "The first agent call replaces the empty state.",
      surfaces: ["local-web", "cloud-web", "self-host-web"],
    },
    {
      id: "api-list",
      outcome: "works",
      observed:
        "With a token, the organization's tool calls are listed the same way the Activity page lists them.",
      proof: "A call made over MCP appears in the list.",
      surfaces: ["cloud-api", "self-host-api"],
    },
    {
      id: "filter-kind",
      outcome: "works",
      observed:
        "The Kind filter, directly after Status, offers All kinds, Read, Write and Destructive; the chosen kind narrows the list together with the other filters.",
      proof: "With Write chosen, every listed call has the write badge and the reads are gone.",
      surfaces: ["local-web", "cloud-web", "self-host-web"],
    },
    {
      id: "kind-in-address",
      outcome: "works",
      observed:
        "The chosen kind is kept in the page address, so a reload or a shared link shows the same calls; an unrecognized kind is ignored.",
      proof: "Opening the address with the destructive kind lists only destructive calls.",
      surfaces: ["local-web", "cloud-web", "self-host-web"],
    },
    {
      id: "clear-kind",
      outcome: "works",
      observed:
        "When no call is of the chosen kind, the page says No tool calls match; Clear filters, the chip and All kinds each restore the list.",
      proof: "After Clear filters, every call is listed and the chip is gone.",
      surfaces: ["local-web", "cloud-web", "self-host-web"],
    },
    {
      id: "load-more-of-kind",
      outcome: "works",
      observed: "With a kind chosen, Load more tool calls adds only older calls of that kind.",
      proof: "After loading more writes, no read is listed.",
      surfaces: ["local-web", "cloud-web", "self-host-web"],
    },
  ],
};
