# Prompt hooks that wrap a command in a `( … )` subshell (atuin, herdr-automatic-rename,
# you-should-use) start a foreground job on every prompt: for a few ms the terminal's
# foreground process group is an exited job. Herdsman 0.58.4 reads that as "prepared
# Coordinator shell foreground evidence is unavailable" and aborts Lead launches
# (boadij/pi-herdsman#1313). Rewrite `( cmd & )` to `{ cmd &! }` and `( cmd )` to `{ cmd }`:
# same commands, never take the terminal, no job-control output.
() {
  setopt local_options extended_glob
  local f b nl=$'\n'
  for f in _atuin_precmd _har_precmd _har_preexec _flush_ysu_buffer; do
    (( $+functions[$f] )) || continue
    b=${functions[$f]}
    b=${b//(#b)\(${nl}([^${nl}]##)\&${nl}([[:blank:]]#)\)/\{${nl}${match[1]}\&!${nl}${match[2]}\}}
    b=${b//(#b)\(${nl}([^${nl}]##)${nl}([[:blank:]]#)\)/\{${nl}${match[1]}${nl}${match[2]}\}}
    functions[$f]=$b
  done
}
