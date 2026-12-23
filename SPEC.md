# Clone product specification

This document describes Clone. It is a local, single-user workspace inspired by Linear. It does not claim complete Linear feature parity. See the [reference audit](docs/REFERENCE-AUDIT.md) for the original observations.

Use the [glossary](GLOSSARY.md) for product terms. Implementation and storage contracts are in the [architecture](docs/ARCHITECTURE.md), [API](docs/API.md), and [CLI](docs/CLI.md) guides.

## Workspace and identities

- Each database contains one workspace with a stable Workspace ID. The UI can select a team and keep the selected team and page in browser storage.
- A team owns its issues, workflow statuses, and cycles. A project can link to multiple teams.
- Members are human profiles. Each member has an actor identity. Agents have persistent actor identities with unique, fixed keys.
- Actors can receive issues, lead projects, participate in teams and projects, subscribe to issues, and own saved views. Authors and activity records use actors.
- Unknown or inactive actors cannot perform new writes or receive new assignments. Deactivation preserves history and existing relationships. An existing inactive participant can remain in an unchanged relationship.
- The web UI uses actor 1. The CLI and API can select another actor. Actor selection does not authenticate a process or enforce roles.
- A CLI mutation resolves its actor from an explicit option, the `CLONE_ACTOR_ID` environment variable, or its payload. A mutation without a selected actor is rejected before storage is changed.
- Human rosters are read-only. Member creation and invitations are not provided.

## Issues and workflow

Issues have a team, identifier, title, workflow status, and priority. Optional fields include an assignee, project, cycle, milestone, parent, estimate, due date, description, and external link.

- New issue identifiers use the team key and next available number. Moving an issue preserves its identifier and reserves that identifier for later creation.
- Statuses belong to teams. A new issue uses the team's default status unless the caller supplies one.
- A simultaneous team and status change resolves the status in the destination team. Without an explicit status, a move keeps the status name when the destination has it; otherwise it uses the destination default.
- A project can contain an issue only when it links to the issue's team. A selected cycle must belong to that team. A selected milestone must belong to the issue's project. Parent links must not form a cycle.
- A move or project change must clear or replace incompatible relationships in the same action. Older records are preserved on reads; changing a cycle or milestone relationship validates it.
- An actor can claim an issue only when it is available, unassigned and in the workflow status named Todo. The claim checks the current revision and blockers in the same transaction. It assigns the caller and sets In Progress. If an update automation overrides either value, the claim fails and all changes roll back. An actor can claim multiple issues. The browser shows **Claim issue** on eligible issues. If the claim conflicts with another change, the browser refreshes the issue and reports the conflict.
- Labels, subscribers, comments, relations, attachments, and sub-issues appear in issue details. Changes to labels and subscribers record activity and run update automations.
- Sub-issue summaries include current workflow status, category, color, Record revision and assignee. Issue relation summaries include the same fields with a `related_` prefix and the related issue archive flag. External URL relations have null issue fields. Sub-issues use issue number and ID order; relations use relation ID order. Archived sub-issues stay hidden; linked archived issues remain visible.
- The browser shows the workflow status and assignee for each sub-issue and related issue. It marks archived issues and shows “Unassigned” when an issue has no assignee. Select an active related issue or sub-issue to open its details. External URLs appear as text.
- The Sub-issues heading shows the number of direct sub-issues in the Completed workflow category and the total number of direct sub-issues. Both counts exclude archived issues. The heading omits progress when no sub-issues are visible.
- An issue dependency appears on both issues. Each issue shows its own direction, Blocks or Blocked by. Repeated links in the same direction appear once. Opposite directions stay distinct. Closing or archiving an issue preserves the dependency. Other relations keep their original direction.
- Issue details group dependencies under Blocked by and Blocks. Each count includes all direct dependencies in that direction. The Linked filter and link count include dependencies in both directions.
- Lists, boards and issue details mark blocked issues. If A blocks B or B is blocked by A, the browser marks B while both issues are active and unarchived. It checks direct relations across teams before filters apply. The detail shows each blocker once. The indicator does not restrict workflow changes.
- Issue details include append-only Work evidence for commits, tests, and artifacts. The browser shows the newest entry first. Each entry shows its type, reference, actor, date, and time. It also shows the result and summary when present.
- In issue details, select Add evidence. Choose a type and enter a reference. The result and summary are optional. Saving evidence records the current actor and keeps the workflow status unchanged.
- Acceptance criteria are optional. Each criterion describes one outcome. Editing or removing it retires its verification. Unchanged criteria keep their IDs and checks. The history retains earlier criteria and evidence. The issue page shows each criterion and its verification or the reason it needs review. If completion fails, the page lists the unmet criteria and keeps the previous status.
- Each verification links one criterion to work evidence on the same issue. A test requires a pass. A commit or artifact can have no result. A failure cannot support verification. A newer result for the same kind and reference supersedes the earlier evidence.
- A reviewer can request changes to a current verification with a nonempty reason. The same reviewer eligibility rules apply. Keep the prior verification, reason, requester and time in history. Only the affected criterion needs a new verification. The browser shows the reason in Pending reviews and retains the correction history in issue details after another verification. The request does not change the workflow status. Reopen completed issues first.
- Self-review is the default. Independent review excludes the assignee and the evidence author. The reviewer, evidence and time are visible in issue details. Reopen a completed issue before editing its criteria.
- A transition to any Completed workflow category requires a valid verification for each criterion. This applies to creation, issue updates, moves and automation rules. A failed check lists unmet criteria and rolls back the entire mutation or Batch. Issues without criteria keep their existing behavior. New evidence does not reopen an issue.
- Archive hides an issue from normal lists and search. Restore makes it available again. Comments and history remain stored.
- Attachments must total no more than 3,000,000 bytes per upload. Empty files are rejected. Downloads use local attachment IDs.

## Projects and planning

- Projects have a name, summary, description, status, priority, lead, linked teams, participants, labels, and optional start and target dates.
- Project statuses are Backlog, Planned, In Progress, Completed, and Canceled.
- Milestones have a name, status, and optional due date. Dependencies link projects. Direct self-dependencies are rejected; dependency graphs do not enforce an acyclic order.
- Removing a project's team is rejected while issues from that team remain linked, including archived issues.
- Progress uses the percentage of non-archived issues in a Completed workflow category and the percentage of Done milestones. When both exist, progress is their average. With neither, progress is zero.
- Project activity keeps the original actor and remains available after the project is archived.
- Project updates store text, author, date, and health: On track, At risk, or Off track.
- Cycles have a team, start, end, status, and nonnegative capacity. Progress counts completed issues; points total issue estimates.
- Triage lists active unassigned issues for the selected team. Accepting an issue assigns it to the current actor and selects Todo when that status exists.

## Finding and displaying work

- Search returns active issues and projects. It matches issue identifiers, titles, descriptions, project names, summaries, and descriptions.
- Resource lists are cursor-paginated and use stable ordering. Supported filters run against SQLite before pagination.
- Issue lists and boards support filters, primary and secondary grouping, sorting, visible properties, sub-issue visibility, and empty status groups.
- Selecting List or Board from a detail returns to the collection. Issue view filters and display settings remain selected.
- The issue details control shows or hides editable properties and labels. It preserves unfinished form input and is disabled when no issue is open.
- Board cards use the selected visible properties. Dragging between status columns changes the issue status with its read Record revision. Each status column accepts drops in the blank space below its cards, through the full board height. Other grouping modes do not accept drops or manual ordering.
- Active and completed visibility use workflow categories, including custom status names. Backlog uses the Backlog category.
- Active excludes the Completed, Canceled, and Duplicate categories. Hiding completed issues hides all three categories. Progress counts only the Completed category.
- Issue filters include status, priority, assignee, creator, project, project status, label, subscribers, relations, external-link presence, and due date.
- The Availability filter applies to issue lists and boards. Blocked shows active issues with a blocker. Available shows active issues without a blocker, including assigned issues. All removes only this filter. Saved issue views without this filter use All.
- The CLI filters issues by availability and assignment before pagination. Direct blockers count across teams and outside the filter results.
- Saved views store issue or project filters and display settings. Their entity is `issues` or `projects`. Scope can be Personal, Workspace, or Team. Scope controls display, not access permissions.
- Team views lists views for the selected team. Opening an issue view with a team selects that team and displays the saved view name.
- My issues can show assigned, created, subscribed, or actor activity records across teams.
- Pending reviews lists open, unarchived issues across teams with at least one unmet criterion. Each entry shows the review mode, unmet criteria and work evidence. Open the issue to verify it. Refresh to see changes from other actors.
- For an issue assigned to an agent, show the assignment time and the latest issue action by that agent during the current assignment. A claim counts as an action. Automated actions and other actors’ actions do not count. Reassignment starts a new interval. Assigning the same agent again does not reset it.
- In Agent activity, select **Inactive assignments** to list open, unarchived issues across teams, longest inactivity first. Include deactivated agents. The threshold includes the selected hour. It defaults to 24 hours. The browser remembers a positive whole number of hours. Refresh to check again. The filter does not change issues.
- Open Work metrics to filter by current team, assignee and the last 7, 30 or 90 days. The default is 30 days across teams. Open a listed issue and return without losing the filters.
- Work metrics exclude archived issues. Issue throughput counts each currently completed issue once if its latest entry into Completed falls within the selected rolling interval, including both endpoints. Reopening removes it from the count. Moving between completed statuses does not restart resolution time. Use the median resolution time of the same issues. Show missing completion dates separately. Do not infer completion from unrelated edits.
- Count currently blocked issues once per issue, regardless of the interval or number of direct blockers. Resolve dependencies across teams before filtering by current team or assignee.
- Agent activity shows issue and project events across teams, newest first. Each work evidence entry appears once with its reference, result and summary when present. The view includes inactive agents. Archived records have no navigation link.
- Select an agent, Work evidence or Failed tests to filter the history. Failed tests includes only test evidence with a fail result. Open an issue or project and return to keep the filters. Select Refresh to read changes from other clients. Show more displays the next 50 entries.
- Inbox supports unread filtering, individual actions, and selected-item or all-item actions for the current actor.
- Preferences store local defaults. Theme, font size, default page, sidebar visibility, auto-assignment in the issue form, and comment submission are applied. Display-name and first-day-of-week values are stored but do not change all surfaces. System theme is displayed as Light. Spelling preference is stored but does not control browser spelling tools.
- Settings shows one active section at a time: Preferences, Workspace, Issues & workflow, Integrations, or Import & export. Workspace and team settings open their related section.

## Automation and persistence

- Automation rules run for issue.created, issue.updated, and issue.completed. Conditions support priority and label names. Actions support assignment, adding a named label, and setting a named team status.
- Automations execute in ID order. They do not recursively emit new automation events. Completion rules run after an update changes the workflow category to Completed.
- Recurring rules support Daily, Weekly, Every 2 weeks, and Monthly. The server checks them every 30 seconds. The CLI can run them explicitly.
- An issue's `recurringRule` field stores metadata. Only a recurring rule creates scheduled issues.
- Scheduling uses UTC dates. A due rule creates one issue, advances past missed dates, and records actor 1. Monthly dates are clamped to the target month's last day. Later runs use that clamped date.
- The database and complete snapshot are synchronized after successful mutations. Import replaces the complete database and attachments without events or automations.
- Mutable records expose a Record revision. A change to an existing record must use the revision that the caller read. A stale change fails without writing.
- A Batch contains canonical workspace mutations. Clone validates and commits the complete Batch in one transaction, then publishes one snapshot.
- The UI issue import creates new issues from an issues array. It does not restore IDs, comments, history, or attachments. The UI uses the selected team for rows without a team ID.
- Refresh and restart preserve records. Browser storage keeps page, team, and sidebar choices on that browser origin.

## Product limits

- No authentication, hosted database, enforced permissions, multi-user synchronization, or workspace switching.
- No connected GitHub/Slack services, AI provider, external notifications, billing, API keys, or plan enforcement.
- No document authoring, reviews, member invitations, or agent chat. Unused tables for those removed surfaces are deleted by supported storage operations.
- No rule editor for disabling or deleting recurring rules or automations. Rules do not execute while the server is stopped unless the CLI runs them.
- No advanced filter builder, templates, manual drag ordering, project membership/priority issue filters, or custom sidebar ordering. Some generic toolbar options apply only to issues; project boards group by project status.
- No complete role or preference enforcement. Decorative window history, arrows, tab, and profile controls are disabled.
- Import is replacement, not merging. Git operations and merge conflict resolution remain manual.

The acceptance checks for changes are in the [development guide](docs/DEVELOPMENT.md).
