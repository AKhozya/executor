import type { Feature } from "../../contracts/feature.ts";
import { hosted, http, orgApi, orgRoute, reach, route } from "../../implementation/build.ts";

export const feature: Feature = {
  id: "apps.add-from-mcp-server",
  title: "Create from an MCP server",
  summary: "Turn a remote MCP server into an app by its URL.",
  reaches: [
    reach(
      "local-web",
      ["Sidebar", "Apps", "Add app", "From an MCP server"],
      [route("/apps/add"), http("POST", "/dashboard/api/apps/import")],
    ),
    ...hosted(
      ["Sidebar", "Apps", "Add app", "From an MCP server"],
      [orgRoute("/apps/add"), orgApi("POST", "/apps/import")],
    ),
  ],
  behaviors: [
    {
      id: "create-from-url",
      outcome: "works",
      observed: "Entering a name and the server's URL creates an app for that server.",
      proof:
        "The new app opens, and its Tools tab lists the server's tools once it can sign in to it.",
    },
    {
      id: "invalid-url-refused",
      outcome: "refuses",
      observed: "A URL that is not a usable web address is refused before anything is created.",
      proof: "The Apps page has no new app.",
    },
    {
      id: "server-sign-in",
      outcome: "works",
      observed:
        "When the server needs sign-in, the app asks for an account before it lists tools. HighLevel sign-in skips the nine permissions its consent page rejects during automatic scope discovery.",
      proof: "After connecting the account, the Tools tab lists the server's tools.",
    },
    {
      id: "server-icon-shown",
      outcome: "works",
      observed: "An app added from a server that publishes its own icon shows that icon.",
      proof:
        "The Apps list, the app's page, its delete page, Activity and the connection app picker show the server's icon.",
    },
    {
      id: "server-icon-theme",
      outcome: "works",
      observed:
        "The app shows the server's light or dark icon to match the device. Without one for that setting, it shows an icon for either setting, then the first usable one.",
      proof: "Changing the device between light and dark changes the app's picture.",
    },
    {
      id: "unusable-server-icon",
      outcome: "works",
      observed:
        "Icons that are malformed, unsafe or too large are skipped without a warning, and the app is still added.",
      proof:
        "The app shows the server's next usable icon, or the picture it would have without one.",
    },
    {
      id: "own-icon-first",
      outcome: "works",
      observed: "An icon the app's code declares or ships replaces the server's icon.",
      proof: "After deploying a version with its own icon, the app shows that icon.",
    },
    {
      id: "server-icon-fails",
      outcome: "works",
      observed: "When the server's icon does not load, the app shows its usual picture.",
      proof: "The app has the picture it would have without a server icon.",
    },
    {
      id: "server-icon-after-sign-in",
      outcome: "works",
      observed:
        "When the server hides its icon until sign-in, the app shows it after an account is connected and the tools are read.",
      proof: "The app has its usual picture at first, and the server's icon on the next load.",
    },
    {
      id: "account-shows-server-icon",
      outcome: "works",
      observed: "An account connected for the app shows the server's icon.",
      proof:
        "The connection link's page, the app's Accounts tab, the connect and naming dialogs and the Accounts page show the server's icon.",
    },
    {
      id: "account-icon-first-app",
      outcome: "works",
      observed:
        "An account linked to several apps with different server icons shows the icon of the app created first.",
      proof: "Linking the account to an older app changes its picture on the Accounts page.",
    },
    {
      id: "server-icon-follows",
      outcome: "works",
      observed:
        "When the app's tools are next read from the server, its picture follows the icon the server publishes then.",
      proof:
        "The app shows the new icon, or its usual picture when the server has none, and keeps the last icon when the read fails.",
    },
  ],
};
