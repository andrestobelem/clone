# Clone

Clone is a local issue and project workspace. This glossary records the concepts used by its product model.

## Workspace structure

**Workspace**:
A container for teams and actors. Members are the people in the workspace.

**Workspace ID**:
A stable reference that identifies one workspace when its files move or are copied.

**Team**:
A group that owns issues, workflow statuses, and cycles. An issue belongs to one team. A project can link to more than one team.
_Avoid_: Squad

**Member**:
A person in the workspace. Each member has an actor identity.

**Actor**:
A person or agent with an identity in the workspace. An actor can perform actions, receive issues, and take part in work.

**Agent**:
A software actor with a persistent identity in the workspace.

**Agent activity**:
The history of issue and project actions and work evidence attributed to an agent. An assignment alone does not establish that the agent performed work.

**Inactive agent assignment**:
An open issue assigned to an agent with no recorded activity by that agent on the issue for the selected interval. The interval starts at assignment if the agent has not acted since then.

**Participant**:
An actor linked to a team or project. A participant can be a member or an agent.

**Team participation**:
The relationship that makes an actor part of a team.
_Avoid_: Team membership (when the relationship can include agents)

**Project participation**:
The relationship that makes an actor part of a project.

## Planning work

**Issue**:
A unit of work owned by one team. It can be assigned to an actor and linked to a project, cycle, or other issue.
_Avoid_: Task, ticket

**Issue identifier**:
A stable reference that identifies one issue in the workspace. An issue keeps this reference when it moves to another team.

**Sub-issue**:
An issue that belongs to a parent issue. Parent and sub-issue relationships form a hierarchy.

**Sub-issue progress**:
The share of a parent issue’s direct, non-archived sub-issues in the Completed workflow category.

**Issue dependency**:
A direct relation between two issues. If A blocks B, B depends on A. The dependency remains visible when either issue closes.

**Issue throughput**:
The number of issues whose current period in the Completed workflow category started during a selected interval.

**Resolution time**:
The elapsed time from issue creation to the start of its current period in the Completed workflow category.

**Blocked issue**:
An active issue that depends on at least one other active issue through a direct blocking relation.

**Available issue**:
An active issue with no active blockers. It can have an assignee.

**Issue claim**:
An actor takes an available, unassigned issue in Todo and starts work on it. The actor becomes the assignee.

**Subscriber**:
An actor that follows an issue.

**Work evidence**:
An attributed reference that records a commit, test result, or artifact for an issue.

**Acceptance criterion**:
A testable outcome that an issue must satisfy.

**Verification**:
An actor’s confirmation that specific work evidence demonstrates an acceptance criterion.

**Correction request**:
A reviewer’s decision that a previous verification needs another review. The reason describes what needs correction.

**Pending review**:
An open, unarchived issue with at least one acceptance criterion that lacks a valid verification.

**Independent review**:
Verification by an actor other than the issue assignee and the author of the selected work evidence.

**Workflow status**:
A state in a team's issue workflow.
_Avoid_: Project status, state (when referring to an issue status)

**Workflow category**:
A classification of workflow statuses that gives them a common meaning across teams. A team can have more than one status in the same category.

**Project**:
A coordinated body of work that organizes issues and milestones. Every linked issue must belong to one of the project's teams.

**Project status**:
A state in a project's lifecycle. It is separate from the workflow statuses of the project's issues.

**Cycle**:
A time-boxed planning period owned by one team.
_Avoid_: Sprint

**Milestone**:
A checkpoint in a project with a status and an optional due date.

## Finding work

**Notification**:
A message for one actor about activity in the workspace.

**Saved view**:
A saved set of filters and display settings for issues or projects. Its scope can be personal, workspace-wide, or team-wide.

## Safe changes

**Record revision**:
A number that identifies the current version of a mutable record. A successful change advances the number.

**Batch**:
An ordered group of workspace changes that succeeds or fails as one action.

## Automatic work

**Automation rule**:
A team rule that changes an issue when an issue event matches its conditions.

**Recurring rule**:
A team schedule that creates issues at a set interval.
