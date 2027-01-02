# Desktop and system files

Only syntax and references can be checked without the live session. Say what the
owner has to look at.

## Sub-features

- `hypr`: Hyprland Lua. `units`: systemd user and system units.
- `etc`: udev, polkit, `/etc` configs. `mac`: launch agents, Mac-only configs.

## How to get to it (user POV)

Login, a key press, a timer, a plugged drive, a reboot.

## Driving it with box.sh

Preconditions: both boxes rendered. Run every check in `before` and `after`:
**new** lines are the finding, since some errors are there without your change.

```bash
for s in before after; do
  "$B" run "$S/$s" bash -c 'Hyprland --verify-config -c ~/.config/hypr/hyprland.lua 2>&1 | grep -v -e DEBUG -e hyprbars' >"$S/$s.hypr"
  "$B" run "$S/$s" bash -c 'systemd-analyze verify --user --man=no ~/.config/systemd/user/*.service ~/.config/systemd/user/*.timer 2>&1' >"$S/$s.units"
done
diff "$S"/before.hypr "$S"/after.hypr; diff "$S"/before.units "$S"/after.units
```

- System units and udev rules, from the clone:
  `"$B" run "$S/after" bash -c 'cd dotfiles && systemd-analyze verify --man=no etc/systemd/system/<unit>; udevadm verify etc/udev/rules.d/<file>'`
- A unit's `ExecStart` or a key binding that calls a script: run that script
  ([scripts](scripts.md)).
- Timer times: `systemd-analyze calendar '<OnCalendar value>'`.
- JSON, TOML: parse the **rendered** file (`jq -e .`, `python3 -c 'import
  tomllib,...'`); XML plists: `python3 -c 'import plistlib,sys;
  plistlib.load(open(sys.argv[1],"rb"))' <file>`.
- Where the program itself can check a config without a session (`visudo -cf`,
  `ghostty +validate-config`, `tmux -f <file> new -d`), use it in the box.

### Vicinae

The real server runs in the box without a screen. Needs the `omarchy` render;
the made-up `settings.json` only imports the rendered file.

```bash
for s in before after; do "$B" run "$S/$s" bash -s <<'E'
echo '{ "imports": ["dotfiles.json"] }' > ~/.config/vicinae/settings.json
QT_QPA_PLATFORM=offscreen timeout 60 dbus-run-session -- bash -c '
  vicinae server >/tmp/vicinae.log 2>&1 & sleep 15
  vicinae ping; echo "commands: $(vicinae cmd ls | wc -l)"
  echo "indexer processes: $(pgrep -cx vicinae-file-in)"; ls ~/.cache/vicinae/file-indexer
  pkill -x vicinae-server' 2>/dev/null
E
done
```

It watches its config: a changed file acts without a restart, but taking a
setting out again needs one.

## Gotchas

- `verify` commands print warnings and still exit 0: read the output.
- Without a compositor `Hyprland --verify-config` reports plugin keys as
  unknown; a wrong option name shows as `unknown config key`.
- Always `Not proven`: how it looks, that a binding does the thing, that a unit
  or rule works on the real hardware, anything on the Mac.
