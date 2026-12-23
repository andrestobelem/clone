import { execFileSync, execFile } from "node:child_process";
import { afterEach, expect, it } from "vitest";
import { action, cleanupDirectories, emptyWorkspace } from "./helpers.js";
import type { JsonObject, Row } from "../src/types.js";

afterEach(cleanupDirectories);

function fixture() {
  const paths = emptyWorkspace();
  for (const key of ["DEV", "OPS"])
    action(paths, "POST", "/api/teams", { name: key, key });
  function create(title: string, fields: JsonObject = {}) {
    return action(paths, "POST", "/api/issues", {
      teamId: 1,
      title,
      status: "Todo",
      ...fields,
    }).issue as { identifier: string; revision: number };
  }
  function link(from: string, to: string, type: string) {
    action(paths, "POST", `/api/issues/${from}/relations`, {
      relatedIssueId: to,
      type,
    });
  }
  const args = ["bin/clone.js", "--db", paths.database, "--json", "issues"];
  function list(...filters: string[]) {
    return JSON.parse(
      execFileSync(
        process.execPath,
        [...args, "list", "--team-id", "1", ...filters],
        { encoding: "utf8" },
      ),
    ) as { items: Row[]; page: { nextCursor: string | null } };
  }
  return { paths, create, link, args, list };
}

it("filters direct blockers across teams before pagination and keeps assignment separate", () => {
  const { paths, create, link, list } = fixture();
  const first = create("First"),
    second = create("Second");
  create("Assigned", { assigneeId: 1 });
  const a = create("A"),
    b = create("B");
  const blocker = create("Other team", { teamId: 2, status: "In Progress" });
  link(a.identifier, blocker.identifier, "blocked by");
  link(blocker.identifier, b.identifier, "blocks");
  link(first.identifier, blocker.identifier, "relates to");
  create("Backlog", { status: "Backlog" });
  create("Closed", { status: "Done" });
  const archived = create("Archived");
  action(paths, "DELETE", `/api/issues/${archived.identifier}`, {
    ifRevision: 1,
  });
  const filters = [
    "--availability",
    "available",
    "--status",
    "Todo",
    "--unassigned",
    "--limit",
    "1",
  ];
  const page = list(...filters);
  expect(page.items).toMatchObject([
    { identifier: second.identifier, revision: 1 },
  ]);
  const last = list(...filters, "--cursor", page.page.nextCursor!);
  expect(last.items).toMatchObject([{ identifier: first.identifier }]);
  expect(last.page.nextCursor).toBeNull();
  expect(
    list("--all", "--availability", "available").items.map((i) => i.title),
  ).toEqual(["Backlog", "Assigned", "Second", "First"]);
  expect(list("--availability", "blocked").items.map((i) => i.title)).toEqual([
    "B",
    "A",
  ]);
  action(paths, "PATCH", `/api/issues/${blocker.identifier}`, {
    status: "Canceled",
    ifRevision: 1,
  });
  expect(list("--availability", "blocked").items).toEqual([]);
});

it("allows exactly one concurrent CLI claim and lets the winner take other work", async () => {
  const { paths, args, create } = fixture();
  const actors = ["builder", "reviewer"].map((key) =>
    Number(
      (action(paths, "POST", "/api/agents", { name: key, key }).agent as Row)
        .id,
    ),
  );
  const first = create("Concurrent");
  const claim = (id: string, actor: number) =>
    new Promise<{ code: number; body: JsonObject }>((resolve, reject) => {
      execFile(
        process.execPath,
        [...args, "claim", id, "--actor", String(actor), "--if-revision", "1"],
        { encoding: "utf8" },
        (error, stdout, stderr) => {
          try {
            resolve({
              code: Number(error?.code ?? 0),
              body: JSON.parse(error ? stderr : stdout),
            });
          } catch (parseError) {
            reject(error ?? parseError);
          }
        },
      );
    });
  const attempts = await Promise.all(
    actors.map((actor) => claim(first.identifier, actor)),
  );
  expect(attempts.map((a) => a.code).sort()).toEqual([0, 3]);
  expect(attempts.find((a) => a.code === 3)?.body.code).toBe("record_conflict");
  const winner = actors[attempts.findIndex((a) => a.code === 0)]!;
  const stored = JSON.parse(
    execFileSync(process.execPath, [...args, "show", first.identifier], {
      encoding: "utf8",
    }),
  );
  expect(stored).toMatchObject({
    revision: 2,
    status: "In Progress",
    assignee_id: winner,
    agentAssignment: { lastActivity: { action: "claimed" } },
  });
  expect(
    stored.activity.filter((e: Row) => e.action === "claimed"),
  ).toMatchObject([{ actor_id: winner }]);
  expect(
    (await claim(create("Second").identifier, winner)).body.issue,
  ).toMatchObject({ status: "In Progress", assignee_id: winner });
});

it("rechecks blockers even if the issue revision did not change", () => {
  const { paths, create, link, list } = fixture();
  const item = create("Candidate");
  const other = create("Blocker", { teamId: 2 });
  expect(
    list("--availability", "available", "--unassigned").items,
  ).toHaveLength(1);
  link(other.identifier, item.identifier, "blocks");
  const claim = () =>
    action(paths, "POST", `/api/issues/${item.identifier}/claim`, {
      ifRevision: item.revision,
    });
  expect(claim).toThrowError(
    expect.objectContaining({ code: "relationship_conflict" }),
  );
  action(paths, "DELETE", `/api/issues/${other.identifier}`, { ifRevision: 1 });
  expect(claim().issue).toMatchObject({
    revision: 2,
    status: "In Progress",
    assignee_id: 1,
  });
});

it("rejects assigned, archived and non-Todo issues without advancing revisions", () => {
  const { paths, create, list } = fixture();
  const archived = create("Archived");
  action(paths, "DELETE", `/api/issues/${archived.identifier}`, {
    ifRevision: 1,
  });
  const candidates = [
    { ...archived, revision: 2 },
    create("Assigned", { assigneeId: 1 }),
    ...["Backlog", "In Progress", "In Review", "Done"].map((status) =>
      create(status, { status }),
    ),
  ];
  const before = list("--all");
  for (const item of candidates) {
    expect(() =>
      action(paths, "POST", `/api/issues/${item.identifier}/claim`, {
        ifRevision: item.revision,
      }),
    ).toThrowError(expect.objectContaining({ code: "relationship_conflict" }));
  }
  expect(list("--all")).toEqual(before);
});

it("rolls back the claim and history if an automation overrides In Progress", () => {
  const { paths, create, args } = fixture();
  const item = create("Automated");
  action(paths, "POST", "/api/automations", {
    teamId: 1,
    name: "Review",
    trigger: { event: "issue.updated" },
    condition: {},
    action: { name: "Set status: In Review" },
  });
  const show = () =>
    execFileSync(process.execPath, [...args, "show", item.identifier], {
      encoding: "utf8",
    });
  const before = show();
  expect(() =>
    action(paths, "POST", `/api/issues/${item.identifier}/claim`, {
      ifRevision: 1,
    }),
  ).toThrow(/automation/);
  expect(show()).toBe(before);
});

it("tracks only the current agent assignment and its own issue actions", () => {
  const { paths, create, args } = fixture();
  const agentId = Number(
    (
      action(paths, "POST", "/api/agents", { key: "owner", name: "Owner" })
        .agent as Row
    ).id,
  );
  const { identifier } = create("Activity", { assigneeId: agentId });
  const route = "/api/issues/" + identifier;
  const show = () =>
    JSON.parse(
      execFileSync(process.execPath, [...args, "show", identifier], {
        encoding: "utf8",
      }),
    );
  const assign = (assigneeId: number | null) =>
    action(paths, "PATCH", route, { assigneeId, ifRevision: show().revision });
  const initial = show();
  expect(initial.agentAssignment).toEqual({
    assignedAt: initial.created_at,
    lastActivity: null,
  });
  action(paths, "POST", route + "/comments", {
    body: "Started",
    actorId: agentId,
  });
  const active = show();
  expect(active.agentAssignment.lastActivity).toMatchObject({
    action: "commented",
    id: active.activity[0].id,
  });
  action(paths, "POST", route + "/comments", { body: "Any news?" });
  assign(agentId);
  expect(show().agentAssignment).toEqual(active.agentAssignment);
  assign(1);
  expect(show().agentAssignment).toBeNull();
  assign(agentId);
  expect(show().agentAssignment.lastActivity).toBeNull();
  action(paths, "POST", route + "/evidence", {
    actorId: agentId,
    kind: "commit",
    reference: "abc",
  });
  expect(show().agentAssignment.lastActivity.action).toBe("evidence_recorded");
  assign(null);
  expect(show().agentAssignment).toBeNull();

  action(paths, "POST", "/api/automations", {
    teamId: 1,
    name: "Assign",
    trigger: { event: "issue.updated" },
    condition: {},
    action: { assignTo: agentId },
  });
  assign(1);
  const automated = show();
  expect(automated.agentAssignment).toEqual({
    assignedAt: automated.activity[0].created_at,
    lastActivity: null,
  });
});
