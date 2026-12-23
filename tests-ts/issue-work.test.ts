import { execFileSync } from "node:child_process";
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
