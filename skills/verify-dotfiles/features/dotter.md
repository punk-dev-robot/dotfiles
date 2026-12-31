# dotter: what a change would deploy

A real deploy of one profile into an empty HOME, listed and compared before and
after. `omarchy` is the PC (with `omarchy-system`), `kubas-mac` the Mac.

## Sub-features

- `map`: which target each file gets, per machine.
- `render`: the text of every `type = "template"` target.
- `unmapped`: a new file that no mapping picks up.

## How to get to it (user POV)

`dotter deploy` on the PC or the Mac, after a pull.

## Driving it with box.sh

Preconditions: both boxes made. `render` empties the box's HOME, so render
before `pi-setup` or anything else that fills it.

```bash
for p in omarchy kubas-mac; do
  "$B" render "$S/before" $p; "$B" render "$S/after" $p
  diff -r -x dotter.log "$S/before/render-$p" "$S/after/render-$p"; echo "$p diff exit $?"
done
```

- `render-<p>/targets.txt`: `link <target> -> <source>` or `file <target>` (a
  rendered copy). `rootfs/etc/...` stands for `/etc/...`.
- `render-<p>/rendered/`: the rendered files. Check a template here: the values
  are filled in and no `{{` is left.
- A new or moved file: `grep <name> "$S"/after/render-*/targets.txt` shows the
  target you meant, on the machines you meant.
- Nothing listed can still be deployed: a `recurse = false` entry in
  `global.toml` (nvim, hammerspoon, karabiner, pi-lsp) is one link to a whole
  folder. Then look for the file at its target:
  `"$B" run "$S/after" ls -l .config/nvim/<path>` (after `render`).
- **An empty diff is a result**, not a pass for the change: a symlinked file
  changed only its content. `git -C "$W" diff --stat "$BASE" HEAD` lists those;
  drive each with its page.

`skills/` is in no mapping, so this folder is never deployed:

```bash
grep -c 'dotfiles/skills/' "$S"/after/render-*/targets.txt      # 0 and 0
```

## Gotchas

- `config/shared/` and `local/` are mapped as whole trees: any new file there is
  deployed. `config/shared/` goes to both machines.
- Plain mappings are per file; `recurse = false` entries are one folder link.
- The box switches the hooks off and drops `sudo` for `/etc`. A change in
  `.dotter/*.sh` is a [script](scripts.md) change.
- The Mac render runs on Linux and has no `local.toml`: host-only values are
  empty.
