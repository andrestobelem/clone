# Architecture

The application runs in one local process or several cooperating local processes. It uses TypeScript, Node.js 24.15 or later, `node:sqlite`, and browser JavaScript.

## Components

| Component | Responsibility |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | UI shell, rendering, forms, navigation, and HTTP requests |
| `website/` | Public product page, social preview image, and Firebase Hosting configuration |
| `src/server.ts` | Static UI files, JSON routes, attachment downloads, and recurring scheduler |
| `src/cli.ts` | Command parser, discovery catalog, queries, payload flags, and output/error handling |
| `src/workspace.ts` | Stable facade for workspace operations |
| `src/seed.ts` | Schema setup, empty workspace data, and demo data |
| `src/workspace-reads.ts` | Bootstrap aggregation and search |
| `src/workspace-mutations.ts` | Mutation dispatch and workspace-wide mutations |
| `src/actors.ts` | Actor lookup, validation, and agent mutations |
| `src/teams.ts` | Team operations and cycle composition |
| `src/projects.ts` | Project reads and mutations |
| `src/issues.ts` | Issue reads, mutations, relationships, and attachments |
| `src/automations.ts` | Automation rule execution |
| `src/recurring.ts` | Recurring rule execution and date advancement |
| `src/workspace-helpers.ts` | Internal mutation and JSON helpers |
| `src/schema.ts` | SQLite schema and stored domain constants |
| `src/validation.ts` | Shared input types, dates, numeric bounds, and payload normalization |
| `src/sync.ts` | File lock, stable snapshots, conflict checks, backups, import/export, migration, and recovery |
| `src/commands.ts` | Canonical CLI paths, options, payload fields, and response contracts |
| `src/database.ts` | `node:sqlite` connection settings and database helpers |
| `bin/clone.js` | npm executable entry point |
| `tests-ts/`, `tests/` | Runtime, package-contract, and UI model checks |

HTTP and CLI mutations call `mutate`, which calls `dispatchMutation` through the workspace facade. The dispatcher validates the shared payload and delegates the action to its domain module. UI forms can apply more specific display and required-field rules.

## Runtime decision

Clone uses one TypeScript runtime on Node.js 24.15 or later. It uses the built-in `node:sqlite` module. The npm package is the only supported distribution. This removes the platform executable download and keeps `npx`, the CLI, the HTTP server, and the scheduler on one implementation.

The migration keeps the existing SQLite schema, snapshot format, HTTP routes, CLI command catalog, actor model, and local-first storage rules. It does not move workspace records to a hosted service. This decision follows the constitution because it reduces the number of runtimes without weakening local ownership, recoverability, or agent access.

Reads use SQL rows or assembled issue/project records. Bootstrap returns the UI data, including related records and progress. It loads active issues and projects plus separate archives. The UI refreshes bootstrap after writes.

The database schema retains some names for format compatibility. Human profiles remain in `members`; actor identity is in `actors`. Use the glossary terms in UI text and documentation. Use the stored names below when reading records or sending payloads.

| Stored or API name | Meaning |
| --- | --- |
| `members`; top-level bootstrap `members` | Human profiles |
| `actors.member_id` | Human profile ID for a member actor; null for an agent |
| `team_members.member_id`, `project_members.member_id` | Actor ID for a participant |
| `issue_subscribers.member_id` | Actor ID for an issue subscriber |
| Team/project `members`; payload `memberIds` | Participants, including members and agents |
| `issue_statuses`; issue `status` | Team workflow statuses |
| `issue_statuses.category`; issue `status_category` | Workflow category |
| Project `status` | Project status |
| `views`; routes `/api/views`; CLI `views` | Saved views |
| `recurring_rules`; route `/api/recurring`; CLI `recurring` | Recurring rules |
| `automations`; route `/api/automations`; CLI `automations` | Automation rules |

## Mutation flow

1. Acquire the database's operating system file lock.
2. Recover an interrupted operation and compare database/snapshot fingerprints.
3. Begin a SQLite write transaction and perform the action. Events and automations use the same transaction.
4. Build a complete snapshot in a staging directory. Record a recovery journal and transaction token.
5. Commit SQLite.
6. Publish the staged snapshot, save fingerprints, and remove completed recovery files.

A failure before commit rolls back records and removes new unreferenced attachment files. A publication failure after commit returns a pending-export error. The caller must recover publication instead of repeating the action.

The CLI, HTTP server, and scheduler share this lock. Do not use a separate lock or write directly to SQLite for normal actions. Filesystem readers outside the application do not acquire this lock; review Git changes before import.

## Storage and recovery

Installed use defaults to the operating system's user data directory. `--local` uses `./.clone/`. `--data-dir` selects an explicit directory. Repository development uses `data/clone/`. Attachments, backups, and `.sync-*` state files are next to the selected database. The default snapshot is `snapshot/` next to that database; `--sync-dir` can select another directory.

SQLite uses foreign keys and WAL mode. Snapshots contain all supported table rows and referenced attachment bytes. IDs, timestamps, inactive actors, archives, and history are retained. The manifest describes format version 3. Format-1 import creates member actors; format-1 and format-2 import adds format-3 workspace metadata.

Format 3 adds a stable Workspace ID, Record revisions, and append-only Work evidence. A caller supplies the revision it read before it changes an existing record. The shared mutation dispatcher checks and advances that revision inside the write transaction. A Batch invokes the same dispatcher for each operation and publishes one snapshot only after the complete transaction commits.

Snapshot JSON is sorted and formatted with stable filenames. Digests detect database and snapshot changes outside synchronization. Validation checks the manifest, field types, foreign keys, actor profiles, issue/team status links, project/team links, and attachment paths and sizes.

Import validates in memory, creates a backup when a database exists, and replaces records and attachments. It does not run events or automations. Empty snapshots are valid storage but need workspace and member records for normal writes.

See [the CLI guide](CLI.md) for backups, recovery commands, format details, and conflict resolution. Never delete recovery files to bypass a conflict.

## UI and scheduling

The UI uses native DOM events and HTML templates. Text values are escaped before insertion. Browser storage holds the selected page/team and sidebar state. Saved views and product preferences are database records.

Dialogs contain keyboard focus and return it on close. Issue and notification rows support keyboard activation. Search requests use a sequence number so an older response cannot replace newer results or update a closed dialog.

The server scheduler runs every 30 seconds. Rules use UTC dates and actor 1. It holds the same storage lock as normal writes. A stopped server does not run rules; missed runs create one issue when processing resumes.

## Boundaries

The server serves only the three UI files and explicit API routes. Attachment reads reject symbolic links and paths outside attachment storage. CLI downloads must be outside database storage and the snapshot directory.

The default bind address is `127.0.0.1`. `CLONE_HOST` can change it, but the application has no authentication or permission enforcement. `PORT` changes the default port 4173. `CLONE_ACCESS_LOG=1` enables HTTP access logs. Actor identity and saved-view scope are not security boundaries.

## Distribution

The root npm package contains the compiled TypeScript runtime and static UI. It does not download a platform executable. `npx @andrestobelem/clone@0.7.0` runs the package executable. `--local` selects `./.clone/`, and `--data-dir` selects an explicit directory.

## Acceptance criteria

Issue activity stores the ordered criteria and each verification. Read events in ID order. Keep a criterion ID only while its text stays in the list. Each verification refers to a criterion ID and an evidence ID from the same issue. Use a client that supports criteria for all writes. Earlier clients can read the snapshot but do not enforce these rules.

### Constitutional check

1. Pass. Criteria and checks stay in the selected workspace.
2. Pass. Review uses local actors and evidence.
3. Pass. HTTP, CLI and Batch use the same issue actions. Automation checks use the same completion rule.
4. Pass. Each change records the actor. Independent review compares actor IDs and does not authenticate a person.
5. Pass. Changes require the issue revision. A failed check rolls back the transaction before snapshot publication.
6. Pass. Existing activity and evidence records preserve the history in format 3 snapshots.
7. Pass. The checks support local issue review.
8. Pass. Acceptance criteria and verification refer to work evidence in the glossary.

### Decision test for correction requests

1. Pass. The workspace owner retains the issue and all decisions.
2. Pass. Review uses only local records.
3. Pass. The command catalog routes CLI, Batch and browser requests to one action.
4. Pass. Each request records the actor, reason and previous verification.
5. Pass. Revision checks protect newer reviews. A transaction records the request.
6. Pass. Existing activity snapshots carry correction requests and verifications.
7. Pass. A reviewer can return local work for correction.
8. Pass. A correction request concerns one verification of one acceptance criterion.

### Decision test for inactive agent assignments

1. Pass. Assignment history stays in the local workspace.
2. Pass. The browser uses issue details and its clock.
3. Pass. Browser, CLI and HTTP reads use the same issue projection.
4. Pass. The projection uses actor IDs and excludes automated actions.
5. Pass. The indicator cannot change the assignment or the issue status.
6. Pass. Existing activity snapshots store assignment changes.
7. Pass. A person can find assigned work that needs attention.
8. Pass. An inactive assignment describes an issue, independent of actor activation.

### Decision test for website deployment

1. Pass. Only public website files from the release enter the deployment directory.
2. Pass. Deployment is separate from local product operations.
3. Pass. One browser check compares the displayed and copied commands with npm.
4. Pass. GitHub records the release and deployment runs. The deployment uses a short-lived Google identity.
5. Pass. Check the tag, commit, package integrity and website before deployment. A manual retry repeats these checks.
6. Pass. No workspace records or snapshots are part of the release workflow.
7. Pass. The website distributes the local installation commands.
8. Pass. The commands retain the documented global and local storage modes.
