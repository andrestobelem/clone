# Development and verification

Read [repository instructions](../AGENTS.md) and [the glossary](../GLOSSARY.md) before changes. Use English technical text with short, direct sentences. Use the same product term across code, UI, and documentation.

## Safe local setup

Install Node.js 24.15 or later. Then run `npm ci` from the repository root. Use an unused directory to keep test data separate from real records:

```sh
npm run build
node bin/clone.js --data-dir /tmp/clone-check init --demo
node bin/clone.js --data-dir /tmp/clone-check serve --port 4174
```

Open [http://127.0.0.1:4174](http://127.0.0.1:4174). Stop the server with Ctrl+C. Reuse the same data directory to test restart. Run `init` without `--demo` to test an empty workspace.

Use the CLI for workspace actions. Tests can build invalid records or inject failures in temporary storage. Do not run import, migration, forced synchronization, or demo initialization against real storage.

## Automated checks

```sh
npm run check
npm pack --dry-run
```

The checks format and type-check the TypeScript source. They also run the runtime, storage, command-contract, and UI model tests. The tests use temporary directories and do not change repository snapshots. GitHub Actions runs the same checks on each pull request and each push to `main`.

Add a regression test for each behavior bug. Test rejected changes and confirm that storage remains unchanged after failure. Do not add tests that only copy implementation details.

## Automated browser checks

Run these commands after `npm ci`. On Linux, add `--with-deps` to the install command if Chromium needs system libraries.

```sh
npx --no-install playwright install --only-shell chromium
npm run test:browser
```

CI runs these checks on pull requests and pushes to main. Chromium uses a temporary demo workspace on loopback. The tests check evidence submission, dependency navigation and agent activity filters. The test runner removes the workspace when the checks finish.

## Website deployment and verification

After a successful Release tag push, Verify published website runs from main. It checks the GitHub release, tag and commit. It stages the public files from that commit and compares the Hosting configuration with main. If you add a public file, update the list in `scripts/stage-website.sh`.

Chromium tests the staged commands. The workflow waits for npm latest to match the version and commit. It downloads the tarball and checks its SHA-512 integrity. It retries every 30 seconds up to 20 times. A separate job repeats the npm check before it obtains short-lived credentials. It deploys only the staged website to `clone-andrestobelem-prod`. The last job checks the public agent command and both displayed and copied installation commands against npm.

### Hosting identity

Use [Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) with GitHub OIDC. Set the repository variable `CLONE_HOSTING_PROVIDER` to the full provider resource name and `CLONE_HOSTING_ACCOUNT` to the service account email. Do not store a service account key. Use a dedicated pool. Map `google.subject=assertion.sub` and `attribute.repository_id=assertion.repository_id`. Restrict the provider to these claims.

```text
assertion.repository_owner_id == '4369467' &&
assertion.repository_id == '1401962092' &&
assertion.ref == 'refs/heads/main' &&
assertion.workflow_ref == 'andrestobelem/clone/.github/workflows/website.yml@refs/heads/main' &&
(assertion.event_name == 'workflow_run' || assertion.event_name == 'workflow_dispatch')
```

Grant the repository principal set for that pool and repository ID `roles/iam.workloadIdentityUser` on the deployment service account. Use a project role with `firebase.projects.get`, `resourcemanager.projects.get`, `firebasehosting.sites.get`, `firebasehosting.sites.list` and `firebasehosting.sites.update`. The project contains other sites. The project role can update them. Keep the fixed site check and restrict changes to the deployment workflow.

### Checks and recovery

- Run `bash tests/stage-website.sh` and `npm run test:browser` for offline release checks.
- Run `RELEASE_TAG=v0.8.0 npm run check:website` with the current tag for a live check. A manual run with a blank release tag also checks the public site without deploying.
- For a failed deployment, check npm latest, the release commit, identity and Hosting logs. Run Verify published website on main with the published tag in `release_tag` to repeat staging, deployment and verification. Do not republish npm or move the tag.
- If only public verification failed, run the manual check with a blank tag first.

## Browser checks

Reload after changes because there is no hot reload. Use temporary storage for this checklist:

- Start both a demo workspace and a workspace without teams. Confirm that the empty state offers team creation and Settings opens.
- Create an issue. Edit its title, status, assignment, dates, comment, and attachment.
- Create a custom Completed status. Check Active, completed visibility, triage, and progress.
- Check issue list and board layouts, filters, grouping, empty groups, and sorting.
- Drag a card into the blank space below another status column, outside its gray card area. Confirm the new status after reload. Repeat with an empty status column. Dropping between columns or under a non-status group must not change a record.
- Create and edit a project. Check teams, participants, milestones, updates, dependencies, archive, and restore.
- Save a team view. Confirm that another team's view does not appear.
- Check Inbox actions, cycles, human rosters, and preferences.
- Check search result ordering while the query changes.
- Use Tab, Shift+Tab, and Escape in dialogs. Confirm visible focus and focus return.
- Check desktop and narrow layouts. Confirm that the browser console has no unexpected errors.
- Refresh and restart the server. Confirm that records remain.

## Documentation and delivery

Treat the implementation and tests as evidence for current behavior. Keep historical observations in [the reference audit](REFERENCE-AUDIT.md), not in current requirements.

Check relative links, command help, examples, routes, and glossary terms. Run examples only with temporary storage. Review `git diff --check`, the final diff, and `git status --short`. Do not include workspace data, backups, generated packages, bytecode, or browser artifacts.

Before release, run `npm pack --dry-run`. Inspect the file list. Install the generated tarball in a temporary directory and run `clone --local init --demo`. Do not create a tag or publish npm without approval.
