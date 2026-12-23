import { execFileSync, spawnSync } from "node:child_process";
import { afterEach, expect, it } from "vitest";
import { importSnapshot } from "../src/sync.js";
import { issueRow } from "../src/issues.js";
import { action, cleanupDirectories, demoWorkspace, read } from "./helpers.js";
import type { JsonObject } from "../src/types.js";

afterEach(cleanupDirectories);

function fixture(fields: JsonObject = {}) {
  const paths = demoWorkspace();
  const created = action(paths, "POST", "/api/issues", {
    title: "Check release",
    teamId: 1,
    assigneeId: 1,
    criteria: ["Install works", "Version matches"],
    ...fields,
  }).issue as { id: number; identifier: string };
  const route = "/api/issues/" + created.identifier;
  const show = () => read(paths, (db) => issueRow(db, created.id)!);
  const post = (verb: string, body: JsonObject) =>
    action(paths, "POST", route + "/" + verb, body);
  const cli = (verb: string, ...args: string[]) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "bin/clone.js",
          "--db",
          paths.database,
          "--json",
          "issues",
          verb,
          created.identifier,
          ...args,
        ],
        { encoding: "utf8" },
      ),
    );
  const evidence = (reference: string, extra: JsonObject = {}) => {
    const { issue } = post("evidence", {
      kind: "commit",
      reference,
      ...extra,
    }) as { issue: { evidence: { id: number }[] } };
    return issue.evidence.at(-1)!.id;
  };
  const check = (criterionId: string, evidenceId: number, actorId = 1) =>
    post("verify", {
      criterionId,
      evidenceId,
      actorId,
      ifRevision: Number(show().revision),
    });
  const criteria = () =>
    show().criteria as { id: string; text: string; problem: string | null }[];
  return { paths, show, post, cli, evidence, check, criteria, route };
}

it("preserves unchanged verifications across edits and a snapshot round trip", () => {
  const { paths, cli, evidence, criteria, show } = fixture();
  const [a, b] = criteria();
  const evidenceId = evidence("abc123");
  const verified = cli(
    "verify",
    "--actor",
    "1",
    "--if-revision",
    "1",
    "--criterion-id",
    a!.id,
    "--evidence-id",
    String(evidenceId),
  ).issue;
  expect(verified.criteria[0]).toMatchObject({
    problem: null,
    verification: { reviewerId: 1, evidenceId },
  });
  const changed = cli(
    "criteria",
    "--actor",
    "1",
    "--if-revision",
    "2",
    "--criteria",
    JSON.stringify(["New check", a!.text]),
  ).issue;
  expect(changed.criteria[1]).toEqual(verified.criteria[0]);
  expect(changed.criteria[0].id).not.toBe(b!.id);
  expect(changed.criteria[0].problem).toBeTruthy();
  const before = show();
  importSnapshot(paths, { force: true });
  expect(show()).toEqual(before);
});

it("rejects invalid criteria and evidence from other issues", () => {
  const { post, check, criteria, paths, show } = fixture();
  const before = show();
  for (const values of [[" "], ["a", " a "], ["a\nb"], [1], null]) {
    expect(() =>
      post("criteria", { criteria: values, ifRevision: 1 }),
    ).toThrow();
  }
  const other = action(paths, "POST", "/api/issues/PRO-93/evidence", {
    kind: "artifact",
    reference: "report",
  }).issue as { evidence: { id: number }[] };
  expect(() => check(criteria()[0]!.id, other.evidence[0]!.id)).toThrow(
    /this issue/,
  );
  expect(show()).toEqual(before);
});

it("requires independent reviewers to differ from both assignee and evidence author", () => {
  const { criteria, check, evidence, post } = fixture({
    reviewMode: "independent",
  });
  const id = criteria()[0]!.id;
  const artifact = evidence("report", { kind: "artifact", actorId: 2 });
  for (const actor of [1, 2])
    expect(() => check(id, artifact, actor)).toThrow(/reviewer/);
  check(id, artifact, 3);
  expect(criteria()[0]!.problem).toBeNull();
  expect(() => post("criteria", { criteria: [], ifRevision: 1 })).toThrow(
    /changed/,
  );
  post("criteria", { criteria: ["Edited"], ifRevision: 2 });
  expect(criteria()[0]!.problem).toBeTruthy();
  expect(() => check(id, artifact, 3)).toThrow(/current criterion/);
});

it("requires passing tests and rejects superseded evidence", () => {
  const { criteria, check, evidence } = fixture();
  const id = criteria()[0]!.id;
  for (const result of [null, "fail", "not_applicable"]) {
    const bad = evidence("npm test", { kind: "test", result });
    expect(() => check(id, bad)).toThrow(/successful/);
  }
  const pass = evidence("npm test", { kind: "test", result: "pass" });
  check(id, pass);
  expect(criteria()[0]!.problem).toBeNull();
  evidence("npm test", { kind: "test", result: "fail" });
  expect(criteria()[0]!.problem).toMatch(/latest/);
  expect(() => check(id, pass)).toThrow(/latest/);
});

it("reports each missing criterion and completes only after all checks pass", () => {
  const { paths, show, route, criteria, check, evidence, cli, post } =
    fixture();
  action(paths, "POST", "/api/statuses", {
    name: "Released",
    teamId: 1,
    category: "Completed",
  });
  const close = () =>
    action(paths, "PATCH", route, {
      status: "Released",
      ifRevision: Number(show().revision),
    });
  const before = show();
  expect(close).toThrowError(
    expect.objectContaining({
      code: "acceptance_incomplete",
      details: {
        unmet: criteria().map(({ id, text, problem }) => ({
          id,
          text,
          problem,
        })),
      },
    }),
  );
  expect(show()).toEqual(before);
  const id = evidence("report", { kind: "artifact" });
  check(criteria()[0]!.id, id);
  expect(close).toThrow(/Version matches/);
  check(criteria()[1]!.id, id);
  const done = cli(
    "update",
    "--if-revision",
    "3",
    "--actor",
    "1",
    "--status",
    "Released",
  ).issue;
  expect(done).toMatchObject({ revision: 4, status_category: "Completed" });
  expect(() => post("criteria", { criteria: [], ifRevision: 4 })).toThrow(
    /Reopen/,
  );
});

it("rejects superseded results even if no revision changed", () => {
  const { paths, show, criteria, evidence, check, route } = fixture({
    criteria: ["Tests pass"],
  });
  check(criteria()[0]!.id, evidence("check", { kind: "test", result: "pass" }));
  evidence("check", { kind: "test", result: "fail" });
  const before = show();
  expect(() =>
    action(paths, "PATCH", route, { status: "Done", ifRevision: 2 }),
  ).toThrow(/latest/);
  expect(show()).toEqual(before);
});

it("rolls back creation, import, and updates when automation or input completes unverified work", () => {
  const { paths, show, route } = fixture();
  const issue = {
    teamId: 1,
    title: "Direct",
    criteria: ["Needs review"],
    status: "Done",
  };
  expect(() => action(paths, "POST", "/api/issues", issue)).toThrow(
    /Needs review/,
  );
  expect(() =>
    action(paths, "POST", "/api/import", { issues: [issue] }),
  ).toThrow(/Needs review/);
  for (const trigger of ["issue.created", "issue.updated"])
    action(paths, "POST", "/api/automations", {
      teamId: 1,
      name: "Auto close",
      trigger: { event: trigger },
      condition: {},
      action: { name: "Set status: Done" },
    });
  const before = show();
  expect(() =>
    action(paths, "PATCH", route, { title: "Changed", ifRevision: 1 }),
  ).toThrow(/Install works/);
  expect(show()).toEqual(before);
  expect(() =>
    action(paths, "POST", "/api/issues", { ...issue, status: "Todo" }),
  ).toThrow(/Needs review/);
  expect(
    action(paths, "POST", "/api/issues", {
      ...issue,
      status: "Todo",
      criteria: [],
    }).issue,
  ).toMatchObject({ status: "Done" });
});

it("checks independent review against the final assignment", () => {
  const { paths, criteria, show, route, check, evidence } = fixture({
    reviewMode: "independent",
    criteria: ["Report"],
  });
  check(criteria()[0]!.id, evidence("report"), 2);
  const before = show();
  expect(() =>
    action(paths, "PATCH", route, {
      status: "Done",
      assigneeId: 2,
      ifRevision: 2,
    }),
  ).toThrow(/reviewer/);
  action(paths, "POST", "/api/automations", {
    teamId: 1,
    name: "Assign",
    trigger: { event: "issue.completed" },
    condition: {},
    action: { assignTo: 2 },
  });
  expect(() =>
    action(paths, "PATCH", route, { status: "Done", ifRevision: 2 }),
  ).toThrow(/reviewer/);
  expect(show()).toEqual(before);
});

it("returns the CLI and Batch conflict without partial writes", () => {
  const { paths, show } = fixture();
  const before = show();
  const id = before.identifier;
  const run = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [
        "bin/clone.js",
        "--db",
        paths.database,
        "--json",
        "--actor",
        "1",
        ...args,
      ],
      { encoding: "utf8" },
    );
  const direct = run(
    "issues",
    "update",
    String(id),
    "--status",
    "Done",
    "--if-revision",
    "1",
  );
  expect(direct.status).toBe(3);
  expect(JSON.parse(direct.stderr)).toMatchObject({
    code: "acceptance_incomplete",
    unmet: expect.any(Array),
  });
  const batch = run(
    "batch",
    "--data",
    JSON.stringify({
      operations: [
        {
          path: ["issues", "comment"],
          arguments: { id, body: "Must roll back" },
        },
        {
          path: ["issues", "update"],
          arguments: { id, status: "Done", ifRevision: 1 },
        },
      ],
    }),
  );
  expect(batch.status).toBe(3);
  expect(JSON.parse(batch.stderr)).toMatchObject({
    code: "batch_failed",
    cause: { code: "acceptance_incomplete" },
  });
  expect(show()).toEqual(before);
});

it("keeps rejected checks through restore and requires a fresh review", () => {
  const { paths, route, post, show, cli, criteria, evidence, check } =
    fixture();
  const [a, b] = criteria();
  const id = a!.id;
  const proof = evidence("abc");
  const request = {
    criterionId: id,
    reason: "Check the report",
    ifRevision: 1,
  };
  expect(() => post("request-changes", request)).toThrow(
    /Choose a verification/,
  );
  check(id, proof);
  check(b!.id, proof);
  const before = show();
  expect(() => post("request-changes", request)).toThrow(/record changed/);
  expect(() =>
    post("request-changes", { ...request, ifRevision: 3, reason: "  " }),
  ).toThrow(/reason/);
  expect(show()).toEqual(before);
  const issue = cli(
    "request-changes",
    "--actor",
    "2",
    "--if-revision",
    "3",
    "--criterion-id",
    id,
    "--reason",
    " Check the report ",
  ).issue;
  expect(issue.criteria[0]).toMatchObject({
    verification: null,
    problem: expect.stringContaining(request.reason),
    corrections: [
      {
        requesterId: 2,
        reason: request.reason,
        verification: { reviewerId: 1, evidenceId: proof },
      },
    ],
  });
  expect(issue.criteria[1].problem).toBeNull();
  const pending = show();
  importSnapshot(paths, { force: true });
  expect(show()).toEqual(pending);
  const close = () =>
    action(paths, "PATCH", route, {
      ifRevision: Number(show().revision),
      status: "Done",
    });
  expect(close).toThrow(/Check the report/);
  expect(() => post("request-changes", { ...request, ifRevision: 4 })).toThrow(
    /Choose a verification/,
  );
  check(id, evidence("corrected"));
  expect(criteria()[0]).toMatchObject({
    problem: null,
    corrections: issue.criteria[0].corrections,
  });
  close();
  expect(() => post("request-changes", { ...request, ifRevision: 6 })).toThrow(
    /Reopen/,
  );
});
