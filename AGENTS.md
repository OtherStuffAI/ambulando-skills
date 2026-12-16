<!-- worktree-lifecycle:v1 -->
## Agent worktrees

- Create temporary Git worktrees under `~/.worktrees/<project>/<repo>-<task-id>/` with a unique task ID. For Ambulando use `~/.worktrees/ambulando/`. Keep `~/code/ambulando/` limited to the primary `android`, `native-ip` and `sol` repositories. Keep temporary clones and checkouts outside the project tree.
- At task completion, automatically remove the task's linked checkout with `git worktree remove` once its changes are merged into the intended integration branch. Check for staged, unstaged, untracked and ignored files first. Preserve deliverables, handoffs and local configuration. Never delete a branch as part of checkout cleanup.
- During housekeeping, inventory linked checkouts with `git worktree list --porcelain`. Remove abandoned worktrees older than seven days (168 hours from checkout creation, not commit age). Verify the creation time from the linked checkout's Git metadata. Exclude primary repositories, locked worktrees and live builds, processes or sessions. Flag uncertain age or ownership for review.
- Flag outstanding edits or unmerged commits for owner review. Before retiring an abandoned checkout, preserve its HEAD in a durable local recovery ref and verify a private recovery archive outside the project containing the index, local changes and any unique files. If recovery or inactivity cannot be verified, leave it in place. Report removals, retained paths, ages and recovery locations.
<!-- /worktree-lifecycle:v1 -->
