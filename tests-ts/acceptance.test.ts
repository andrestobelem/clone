import { execFileSync } from "node:child_process";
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
