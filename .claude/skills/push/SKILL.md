---
name: push
description: Push the current branch to remote. Use when the user wants to push, sync, or publish their commits.
allowed-tools: Bash(git status *) Bash(git branch --show-current) Bash(git log *)
model: haiku
---

Push the current branch to remote.

## Steps

1. Run `git status` to verify the working tree is clean
2. Show the current branch and pending commits with `git log @{u}..HEAD --oneline`
3. Ask the user to confirm before pushing, because a push is hard to take back and a push to `main` deploys production
4. Push: `git push` or `git push -u origin <branch>` if no upstream is set yet
5. Confirm success
