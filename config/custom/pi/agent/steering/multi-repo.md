---
kind: briefing
when:
  tools: ["repowise_*"]
---
## Multi-repo workspaces

When cwd is a workspace root (a dir with `.repowise-workspace.yaml` above sibling git repos):
scope the work before implementation, even when it looks single-repo. Work from the
target member repo for single-repo changes. Ask the owner before starting a cross-repo
ticket. Inside a member repo or worktree, tell the owner the moment scope touches a sibling repo.
