import { randomUUID } from "node:crypto";
import { one, rows, run, type Database } from "./database.js";
import { CloneError, RelationshipConflictError } from "./errors.js";
import type { JsonObject, Row } from "./types.js";
import { event, fail, isObject, parseJson } from "./workspace-helpers.js";

type Criterion = { id: string; text: string };
type ReviewMode = "self" | "independent";
type Check = {
  evidenceId: number;
  reviewerId: number;
  reviewer: string;
  verifiedAt: string;
};

function definitions(database: Database, issueId: number) {
  const latest = one(
    database,
    `SELECT payload FROM activity_events WHERE entity_type='issue'
    AND entity_id=? AND action='criteria_set' ORDER BY id DESC LIMIT 1`,
    issueId,
  );
  if (!latest)
    return { criteria: [] as Criterion[], reviewMode: "self" as ReviewMode };
  const payload = parseJson(latest.payload, null);
  if (
    !isObject(payload) ||
    !Array.isArray(payload.criteria) ||
    !payload.criteria.every(
      (c) =>
        isObject(c) && typeof c.id === "string" && typeof c.text === "string",
    ) ||
    (payload.reviewMode !== "self" && payload.reviewMode !== "independent")
  )
    fail("Invalid acceptance criteria in issue history");
  return {
    criteria: payload.criteria as Criterion[],
    reviewMode: payload.reviewMode,
  };
}

export function setCriteria(
  database: Database,
  issueId: number,
  actor: number,
  data: JsonObject,
) {
  const previous = definitions(database, issueId);
  const reviewMode =
    data.reviewMode === undefined ? previous.reviewMode : data.reviewMode;
  if (reviewMode !== "self" && reviewMode !== "independent")
    fail("Use self or independent review");
  if (!Array.isArray(data.criteria))
    fail("Supply an array of acceptance criteria");
  const seen = new Set<string>();
  const criteria = data.criteria.map((value) => {
    if (typeof value !== "string" || !value.trim() || /[\r\n]/.test(value))
      fail("Enter one nonempty line per criterion");
    const text = value.trim();
    if (seen.has(text)) fail("Remove duplicate criteria");
    seen.add(text);
    return (
      previous.criteria.find((c) => c.text === text) ?? {
        id: randomUUID(),
        text,
      }
    );
  });
  event(database, "issue", issueId, actor, "criteria_set", {
    criteria,
    reviewMode,
  });
}

function evidenceProblem(evidence: Row[], evidenceId: number) {
  const entry = evidence.find((item) => item.id === evidenceId);
  if (!entry) return "Choose evidence from this issue";
  if (
    evidence.some(
      (other) =>
        Number(other.id) > evidenceId &&
        other.kind === entry.kind &&
        other.reference === entry.reference,
    )
  )
    return "Verify the latest evidence for this reference";
  if (
    entry.result === "fail" ||
    (entry.kind === "test" && entry.result !== "pass")
  )
    return "Provide successful evidence";
  return null;
}

export function acceptance(
  database: Database,
  issueId: number,
  assignee: unknown,
  evidence: Row[],
) {
  const { criteria, reviewMode } = definitions(database, issueId);
  const checks = new Map<string, Check>();
  if (criteria.length) {
    for (const row of rows(
      database,
      `SELECT e.payload,e.actor_id,e.created_at,a.name AS reviewer
      FROM activity_events e JOIN actors a ON a.id=e.actor_id
      WHERE e.entity_type='issue' AND e.entity_id=? AND e.action='criterion_verified' ORDER BY e.id`,
      issueId,
    )) {
      const payload = parseJson(row.payload, null);
      if (
        !isObject(payload) ||
        typeof payload.criterionId !== "string" ||
        !Number.isInteger(payload.evidenceId)
      )
        fail("Invalid verification in issue history");
      checks.set(payload.criterionId, {
        evidenceId: Number(payload.evidenceId),
        reviewerId: Number(row.actor_id),
        reviewer: String(row.reviewer),
        verifiedAt: String(row.created_at),
      });
    }
  }
  return {
    reviewMode,
    criteria: criteria.map((c) => {
      const verification = checks.get(c.id) ?? null;
      const problem = verification
        ? reviewProblem(
            reviewMode,
            assignee,
            evidence,
            verification.evidenceId,
            verification.reviewerId,
          )
        : "Verify with evidence";
      return { ...c, verification, problem };
    }),
  };
}

function reviewProblem(
  mode: string,
  assignee: unknown,
  evidence: Row[],
  evidenceId: number,
  reviewer: number,
) {
  const problem = evidenceProblem(evidence, evidenceId);
  if (problem) return problem;
  if (
    mode === "independent" &&
    (assignee === reviewer ||
      evidence.find((e) => e.id === evidenceId)?.actor_id === reviewer)
  )
    return "Use a reviewer other than the assignee and evidence author";
  return null;
}

export function changeAcceptance(
  database: Database,
  issueId: number,
  actor: number,
  action: string,
  data: JsonObject,
  stamp: string,
) {
  const issue = one(
    database,
    `SELECT i.assignee_id,s.category FROM issues i JOIN issue_statuses s ON s.id=i.status_id WHERE i.id=?`,
    issueId,
  )!;
  if (issue.category === "Completed")
    throw new RelationshipConflictError(
      "Reopen the issue before changing its acceptance criteria or checks",
    );
  if (action === "criteria") setCriteria(database, issueId, actor, data);
  else {
    const { criterionId, evidenceId } = data;
    const { criteria, reviewMode } = definitions(database, issueId);
    if (
      typeof criterionId !== "string" ||
      !criteria.some((c) => c.id === criterionId)
    )
      fail("Choose a current criterion from this issue");
    if (
      typeof evidenceId !== "number" ||
      !Number.isSafeInteger(evidenceId) ||
      evidenceId < 1
    )
      fail("Choose an evidence ID");
    const evidence = rows(
      database,
      "SELECT * FROM work_evidence WHERE issue_id=?",
      issueId,
    );
    const problem = reviewProblem(
      reviewMode,
      issue.assignee_id,
      evidence,
      evidenceId,
      actor,
    );
    if (problem) throw new RelationshipConflictError(problem);
    event(database, "issue", issueId, actor, "criterion_verified", {
      criterionId,
      evidenceId,
    });
  }
  run(database, "UPDATE issues SET updated_at=? WHERE id=?", stamp, issueId);
}

// Call after the write, inside the same transaction, to check the final assignee.
export function checkCompletion(database: Database, issueId: number) {
  const issue = one(
    database,
    `SELECT i.assignee_id FROM issues i JOIN issue_statuses s ON s.id=i.status_id
    WHERE i.id=? AND s.category='Completed'`,
    issueId,
  );
  if (!issue) return;
  const evidence = rows(
    database,
    "SELECT id,actor_id,kind,reference,result FROM work_evidence WHERE issue_id=?",
    issueId,
  );
  const { criteria } = acceptance(
    database,
    issueId,
    issue.assignee_id,
    evidence,
  );
  const unmet = criteria
    .filter((c) => c.problem)
    .map(({ id, text, problem }) => ({ id, text, problem }));
  if (unmet.length)
    throw new CloneError(
      "Cannot complete issue. " +
        unmet.map((c) => c.text + " — " + c.problem).join("; "),
      "acceptance_incomplete",
      3,
      { unmet },
    );
}
