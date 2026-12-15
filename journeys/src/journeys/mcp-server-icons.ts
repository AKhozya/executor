import type { Journey } from "../contracts/journey.ts";

export const shown = {
  id: "mcp-server-icons.shown",
  feature: "apps.add-from-mcp-server",
  surface: "local-web",
  title: "An app added from an MCP server shows the server's icon wherever its picture is drawn",
  instance: "local",
  proves: ["apps.add-from-mcp-server/server-icon-shown"],
  checkpoints: [
    {
      id: "app",
      behavior: "apps.add-from-mcp-server/server-icon-shown",
      caption: "AC1: The new app's page shows the server's icon",
    },
    {
      id: "apps",
      behavior: "apps.add-from-mcp-server/server-icon-shown",
      caption: "AC1: The Apps list shows the server's icon on the app",
      unordered: {
        items: 'link "Open ',
        because: "the Apps page lists apps in id order, and Local mints app ids at random",
      },
    },
    {
      id: "delete",
      behavior: "apps.add-from-mcp-server/server-icon-shown",
      caption: "AC1: The app's delete page shows the server's icon",
    },
    {
      id: "picker",
      behavior: "apps.add-from-mcp-server/server-icon-shown",
      caption: "AC1: The connection app picker shows the server's icon on the app",
    },
    {
      id: "activity",
      behavior: "apps.add-from-mcp-server/server-icon-shown",
      caption: "AC1: Activity shows the server's icon on the app's tool call",
    },
  ],
} as const satisfies Journey;

export const themes = {
  id: "mcp-server-icons.themes",
  feature: "apps.add-from-mcp-server",
  surface: "local-web",
  title: "The server's light or dark icon follows the device, with a fallback when one is missing",
  instance: "local",
  proves: ["apps.add-from-mcp-server/server-icon-theme"],
  checkpoints: [
    {
      id: "light",
      behavior: "apps.add-from-mcp-server/server-icon-theme",
      caption: "AC2: Under a light device setting, apps show their server's light icon",
      unordered: {
        items: 'link "Open ',
        because: "the Apps page lists apps in id order, and Local mints app ids at random",
      },
    },
    {
      id: "dark",
      behavior: "apps.add-from-mcp-server/server-icon-theme",
      caption: "AC2: Under a dark device setting, apps show their server's dark icon",
      unordered: {
        items: 'link "Open ',
        because: "the Apps page lists apps in id order, and Local mints app ids at random",
      },
    },
  ],
} as const satisfies Journey;

export const unusable = {
  id: "mcp-server-icons.unusable",
  feature: "apps.add-from-mcp-server",
  surface: "local-web",
  title: "Unusable server icons are skipped, and an app with no usable one keeps today's picture",
  instance: "local",
  proves: ["apps.add-from-mcp-server/unusable-server-icon"],
  checkpoints: [
    {
      id: "skipped",
      behavior: "apps.add-from-mcp-server/unusable-server-icon",
      caption: "AC4: One app shows the usable icon after the unsafe ones, the other no server icon",
      unordered: {
        items: 'link "Open ',
        because: "the Apps page lists apps in id order, and Local mints app ids at random",
      },
    },
  ],
} as const satisfies Journey;

export const order = {
  id: "mcp-server-icons.order",
  feature: "apps.add-from-mcp-server",
  surface: "local-web",
  title: "An icon the app declares or ships replaces the server's, and one that fails falls back",
  instance: "local",
  proves: ["apps.add-from-mcp-server/server-icon-fails", "apps.add-from-mcp-server/own-icon-first"],
  checkpoints: [
    {
      id: "server",
      behavior: "apps.add-from-mcp-server/server-icon-fails",
      caption: "AC5: Apps show the server's icon, or today's picture where that icon fails to load",
      unordered: {
        items: 'link "Open ',
        because: "the Apps page lists apps in id order, and Local mints app ids at random",
      },
    },
    {
      id: "own",
      behavior: "apps.add-from-mcp-server/own-icon-first",
      caption: "AC5: After deploying, declared and shipped icons replace the server's icon",
      unordered: {
        items: 'link "Open ',
        because: "the Apps page lists apps in id order, and Local mints app ids at random",
      },
    },
  ],
} as const satisfies Journey;

export const signIn = {
  id: "mcp-server-icons.sign-in",
  feature: "apps.add-from-mcp-server",
  surface: "local-web",
  title:
    "A server that hides its icon until sign-in gives the app its icon once its tools are read",
  instance: "local",
  provider: "mcp",
  proves: ["apps.add-from-mcp-server/server-icon-after-sign-in"],
  checkpoints: [
    {
      id: "before",
      behavior: "apps.add-from-mcp-server/server-icon-after-sign-in",
      caption: "AC6: Before an account is connected, the app is added with today's picture",
    },
    {
      id: "after",
      behavior: "apps.add-from-mcp-server/server-icon-after-sign-in",
      caption: "AC6: After connecting an account and reading the tools, it shows the server's icon",
    },
  ],
} as const satisfies Journey;

export const account = {
  id: "mcp-server-icons.account",
  feature: "apps.add-from-mcp-server",
  surface: "local-web",
  title: "An account connected for the app shows the server's icon wherever its picture is drawn",
  instance: "local",
  provider: "mcp",
  proves: ["apps.add-from-mcp-server/account-shows-server-icon"],
  checkpoints: [
    {
      id: "link",
      behavior: "apps.add-from-mcp-server/account-shows-server-icon",
      caption: "AC7: The page opened from an account connection link shows the server's icon",
    },
    {
      id: "connect",
      behavior: "apps.add-from-mcp-server/account-shows-server-icon",
      caption: "AC7: The app's Accounts tab and its connect dialog show the server's icon",
    },
    {
      id: "naming",
      behavior: "apps.add-from-mcp-server/account-shows-server-icon",
      caption: "AC7: The Name this account dialog shows the server's icon",
    },
    {
      id: "accounts",
      behavior: "apps.add-from-mcp-server/account-shows-server-icon",
      caption: "AC7: The Accounts page shows the server's icon on the account",
    },
    {
      id: "disconnect",
      behavior: "apps.add-from-mcp-server/account-shows-server-icon",
      caption: "AC7: The account's disconnect dialog shows the server's icon",
    },
    {
      id: "declared",
      behavior: "apps.add-from-mcp-server/account-shows-server-icon",
      caption: "AC7: An icon the app's code declares does not change the account's row",
    },
  ],
} as const satisfies Journey;

export const sharedAccount = {
  id: "mcp-server-icons.shared-account",
  feature: "apps.add-from-mcp-server",
  surface: "local-web",
  title: "An account linked to several apps shows the server icon of the app created first",
  instance: "local",
  provider: "mcp",
  proves: ["apps.add-from-mcp-server/account-icon-first-app"],
  checkpoints: [
    {
      id: "newer",
      behavior: "apps.add-from-mcp-server/account-icon-first-app",
      caption: "AC7: Linked to the newer app only, the account shows that app's server icon",
    },
    {
      id: "both",
      behavior: "apps.add-from-mcp-server/account-icon-first-app",
      caption: "AC7: Linked to both apps, the account shows the older app's server icon",
      unordered: {
        items: 'link "',
        because: "an account's row lists its apps in id order, and Local mints app ids at random",
      },
    },
  ],
} as const satisfies Journey;

export const changed = {
  id: "mcp-server-icons.changed",
  feature: "apps.add-from-mcp-server",
  surface: "local-web",
  title: "Reading an app's tools brings in the server's changed icon, and a failed read keeps it",
  instance: "local",
  proves: ["apps.add-from-mcp-server/server-icon-follows"],
  checkpoints: [
    {
      id: "before",
      behavior: "apps.add-from-mcp-server/server-icon-follows",
      caption: "AC8: Before their tools are read, the apps show the icon from when they were added",
      unordered: {
        items: 'link "Open ',
        because: "the Apps page lists apps in id order, and Local mints app ids at random",
      },
    },
    {
      id: "after",
      behavior: "apps.add-from-mcp-server/server-icon-follows",
      caption: "AC8: After the read, they show the new icon, no server icon, and the kept icon",
      unordered: {
        items: 'link "Open ',
        because: "the Apps page lists apps in id order, and Local mints app ids at random",
      },
    },
  ],
} as const satisfies Journey;
