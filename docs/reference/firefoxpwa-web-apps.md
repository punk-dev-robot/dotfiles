# Web apps as FirefoxPWA (PWAsForFirefox) scratchpads

All browser-based apps run through PWAsForFirefox (`firefoxpwa` CLI + Zen extension), one Firefox runtime
window per site, toggled as Hyprland scratchpads. Replaced Zen taskbar tabs, the `linear-desktop-bin` wrapper
and Todoist. Kept native: Notion (`notion-app-electron`, offline + `notion://`), Proton Mail (official Electron
client), Slack, Obsidian.

## Layout

| profile | id | sites | why |
|---|---|---|---|
| Work | `01M2TW5QTJCTQWA3YZCP436GEB` | Google Meet, Linear, Plannotator Inbox | one Swap Google login shared by all work sites; Plannotator needs no login |
| Personal | `01M2V2Q10Z6MSNXPKXKXWCBK54` | YouTube, X, WhatsApp, Reclaim | private logins |

Site IDs (= window class suffix `FFPWA-<id>`) are in `~/.local/share/firefoxpwa/config.json`; every binding in
`config/omarchy/hypr/bindings.lua` uses `pwa(key, name, site)` which wraps `scratch()` with
`firefoxpwa site launch <id>`. Site IDs are **not** profile IDs — don't mix them.

- `url-open` (`local/bin/`) routes `meet.google.com` and every `linear.app/swap-commerce/…` page (+ `/issue/<ID>`)
  to the PWA with `--url`; other workspaces, marketing, login and OAuth paths stay in Zen. WhatsApp: `web.whatsapp.com`,
  `wa.me/<phone>` and `api.whatsapp.com/send` → WhatsApp PWA (`/send?phone=`). YouTube/X deliberately stay in Zen
  (multiple tabs). Google's redirector (`google.com/url?url=…`, wraps every Meet chat link) is unwrapped first —
  handed on as-is, Zen shows a "Redirect notice" interstitial.
  Meet additionally has the extension's native URL handler enabled (`enabled_url_handlers`), so no Tridactyl hook
  — adding one double-dispatches.
- The Default profile (`0000…`) is empty; the extension recreates it, leave it.

## Plannotator Inbox (local server)

| key | site id | URL | launch |
|---|---|---|---|
| `SUPER + SHIFT + P` | `01M99GRNQ2QBYFMQ9YYK72PZ1T` | `http://plannotator.localhost:35463/` | `plannotator-app` (`local/bin/`) |

- Server: `config/omarchy/systemd/plannotator-inbox-autostart.service` (`default.target`, enabled by
  `post_deploy.sh`) runs `plannotator inbox --no-open` at login. One Inbox per data dir: when a pi session already
  started one, the unit's run exits 0 and stays inactive (`Restart=on-failure`, no loop). Not named
  `plannotator-inbox.service`: Plannotator writes that one itself while Settings → Scheduled threads/Routines is on
  (and `plannotator uninstall` deletes it); turning Routines on makes ours redundant.
- `plannotator-app` runs `plannotator inbox --background` first (starts a stopped Inbox, prints its URL), then
  `firefoxpwa site launch`; `plannotator-app <thread id | url>` opens a thread. Not `pwa()` in bindings.lua, which
  would skip the start.
- Host name: Plannotator's own Settings switch "Open Plannotator at plannotator.localhost" = `"urlHost":
  "plannotator.localhost"` in `~/.plannotator/config.json` (runtime file, not in this repo). Printed links use it and
  `localhost:<port>` redirects there. `*.localhost` resolves to loopback (nss-resolve/myhostname, and Firefox itself).
  No port-80 proxy: the Inbox's local-only checks want the real port in `Host` and reject `X-Forwarded-*`.
- Port: not configurable (`PLANNOTATOR_PORT` is ignored for the Inbox); it reuses the previous port from
  `~/.plannotator/inbox/inbox.json` and only moves when that port is busy. The PWA's scope is the origin incl. port,
  so after a move `plannotator-app` warns; reinstall with
  `firefoxpwa site uninstall <id>` + `firefoxpwa site install http://plannotator.localhost:<port>/manifest.webmanifest
  --profile 01M2TW5QTJCTQWA3YZCP436GEB` and update the id in `plannotator-app` and bindings.lua.
- Desktop notifications: per origin and per profile; allow once in the PWA (Inbox banner → Turn on).

## Repo-managed files

- `config/omarchy/firefoxpwa/work/user.js` → `<Work profile>/user.js`; `personal/user.js` is a repo-internal
  symlink to it → `<Personal profile>/user.js` (dotter refuses one source mapped twice). `prefs.js` is runtime
  state, never managed.
- `config/omarchy/omarchy/themed/firefoxpwa.css.tpl` + `hooks/theme-set.d/firefoxpwa`: omarchy palette on the
  icon bar, same pattern as Zen (`omarchy-app-theming.md`). Hook loops all profiles, so new profiles are themed
  on the next `omarchy-theme-set`.

### user.js prefs and why

| pref | why |
|---|---|
| `firefoxpwa.launchType = 2` | reuse the open window/tab and navigate; `3` would focus and ignore the clicked URL |
| `browser.tabs.inTitlebar = 0`, `browser.tabs.drawInTitlebar = false` | no CSD title bar under Hyprland (PWA runtime defaults both on; use bool `false` not `0`) |
| `firefoxpwa.sitesSetThemeColor = false`, `firefoxpwa.dynamicThemeColor = false` | otherwise the icon bar is painted with the manifest/page `theme_color` (Meet: `#1a73e8` Google blue) via an injected `<style>` |
| `firefoxpwa.openOutOfScopeInDefaultBrowser = true` | out-of-scope top-level GET is cancelled and handed to the xdg https handler (`url-open`): app links → their PWA / Notion app, rest → Zen tab. Off = link navigates the PWA itself |
| `firefoxpwa.linksTarget = 3`, `browser.tabs.loadDivertedInBackground = true` | `_blank` links open a background tab. Runtime default `1` (current tab) navigates the app tab itself before the hand-off above cancels it: Meet treats that as leaving the call. `2` (new window) left an empty window per click (hand-off cancels, never closes; PWAsForFirefox#677). Side effect: no tab strip, so in-app ctrl/middle-click lands in a hidden tab (`Ctrl+Tab`) |
| `firefoxpwa.shortcuts.closeTab/closeWindow = false` | no `Ctrl+W` / `Ctrl+Shift+W`: a habitual close drops a Meet call. Close with Hyprland; `Ctrl+Shift+Q` still quits |
| `firefoxpwa.allowedDomains` | hosts exempt from the above (wildcards on host): Google/YouTube login + consent, X/Twitter API. Without them SSO bounces to Zen |
| `toolkit.legacyUserProfileCustomizations.stylesheets = true` | loads `chrome/userChrome.css` → `omarchy.css` |
| `firefoxpwa.enableHidingIconBar` | Personal `true`, **Work `false`**. Not harmless: with the Icon Bar hidden (`TabsToolbar collapsed` in the profile's `xulstore.json`), permission prompts lose their anchor and flicker unclickably, e.g. Meet screen share (PWAsForFirefox#529, upstream user guide). Work's bar is shown again since 2026-12-08; `Ctrl+Alt` shows a hidden bar temporarily |

Prefs are read at **full app start**; hiding a scratchpad doesn't restart anything. Close with `Ctrl+Shift+Q`
inside the app, then relaunch.

### CSS gotcha

With `inTitlebar=0` the runtime's `browser.css` hides favicon + title
(`html:not([tabsintitlebar]):not([customtitlebar]) .site-info > * { display: none }`) assuming a native title
bar shows them. The tpl re-shows them with `display: flex !important` (user-sheet `!important` beats the runtime's
author sheet; `revert` did not work). Without it the icons also drift left when `.site-info` is empty.

## Adding a site

CLI works when the manifest is publicly fetchable:

```
firefoxpwa site install <manifest-url> --profile <profile-id> [--document-url <url>]
```

Otherwise (X: `crossorigin="use-credentials"`, Reclaim: manifest at `/manifest.webmanifest`) install from Zen:
PWAsForFirefox toolbar icon → Install → **profile dropdown = Work/Personal** (leaving "create new" makes a
stray profile — `firefoxpwa profile remove <id>`), and untick **Use manifest** if it fails to parse. Then read the
id from `config.json`, add a `pwa(...)` binding, `hyprctl reload`.

## Known non-issues

- Meet's "Click Allow" overlay for a few seconds after navigating to a meeting is Meet's own UI, permissions are
  granted permanently (`permissions.sqlite`). Same in Zen: zen-browser/desktop#6844.
- `hyprctl dispatch closewindow …` is wrong on Lua Hyprland; use
  `hyprctl eval 'hl.dispatch(hl.dsp.workspace.toggle_special("meet"))'` etc.
