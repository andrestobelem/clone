export type FieldType = "string" | "integer" | "number" | "json";

export interface ActionCommand {
  readonly method: string;
  readonly route: string;
  readonly fields: readonly string[];
  readonly required?: readonly string[];
}

export const fieldTypes: Readonly<Record<string, FieldType>> = {
  actorId: "integer",
  ifRevision: "integer",
  title: "string",
  name: "string",
  description: "string",
  summary: "string",
  status: "string",
  body: "string",
  health: "string",
  key: "string",
  icon: "string",
  color: "string",
  category: "string",
  timezone: "string",
  estimateType: "string",
  dueDate: "string",
  startDate: "string",
  targetDate: "string",
  startsAt: "string",
  endsAt: "string",
  cadence: "string",
  nextRun: "string",
  externalUrl: "string",
  scope: "string",
  entity: "string",
  section: "string",
  url: "string",
  type: "string",
  relatedIssueId: "string",
  reference: "string",
  result: "string",
  kind: "string",
  teamId: "integer",
  projectId: "integer",
  cycleId: "integer",
  milestoneId: "integer",
  assigneeId: "integer",
  leadId: "integer",
  parentId: "integer",
  dependsOnId: "integer",
  resourceId: "integer",
  labelIds: "json",
  teamIds: "json",
  memberIds: "json",
  subscriberIds: "json",
  ids: "json",
  filters: "json",
  display: "json",
  trigger: "json",
  condition: "json",
  action: "json",
  value: "json",
  dependencies: "json",
  milestones: "json",
  recurringRule: "json",
  isFavorite: "json",
  issues: "json",
  estimate: "number",
  capacity: "number",
  priority: "string",
  updatedSince: "string",
  defaultHome: "string",
  displayNames: "string",
  firstDayOfWeek: "string",
  commentSubmit: "string",
  theme: "string",
  fontSize: "string",
  sidebar: "json",
  autoAssignToSelf: "json",
  spelling: "json",
};

export const resources: Readonly<Record<string, string>> = {
  actors: "actors",
  agents: "actors",
  issues: "issues",
  projects: "projects",
  teams: "teams",
  members: "members",
  statuses: "issue_statuses",
  labels: "labels",
  cycles: "cycles",
  views: "views",
  inbox: "notifications",
  automations: "automations",
  recurring: "recurring_rules",
  settings: "app_settings",
  preferences: "app_settings",
  workspace: "workspace",
};

const action = (
  method: string,
  route: string,
  fields: readonly string[] = [],
  required: readonly string[] = [],
): ActionCommand => ({ method, route, fields, required });

export const actions: Readonly<
  Record<string, Readonly<Record<string, ActionCommand>>>
> = {
  agents: {
    create: action(
      "POST",
      "/api/agents",
      ["key", "name", "teamId"],
      ["key", "name"],
    ),
    update: action(
      "PATCH",
      "/api/agents/{id}",
      ["name", "ifRevision"],
      ["name", "ifRevision"],
    ),
    deactivate: action(
      "POST",
      "/api/agents/{id}/deactivate",
      ["ifRevision"],
      ["ifRevision"],
    ),
    restore: action(
      "POST",
      "/api/agents/{id}/restore",
      ["ifRevision"],
      ["ifRevision"],
    ),
  },
  issues: {
    create: action(
      "POST",
      "/api/issues",
      [
        "title",
        "teamId",
        "description",
        "status",
        "priority",
        "assigneeId",
        "projectId",
        "cycleId",
        "milestoneId",
        "dueDate",
        "estimate",
        "parentId",
        "recurringRule",
        "externalUrl",
        "labelIds",
        "subscriberIds",
      ],
      ["title"],
    ),
    update: action(
      "PATCH",
      "/api/issues/{id}",
      [
        "title",
        "teamId",
        "description",
        "status",
        "priority",
        "assigneeId",
        "projectId",
        "cycleId",
        "milestoneId",
        "dueDate",
        "estimate",
        "parentId",
        "recurringRule",
        "externalUrl",
        "labelIds",
        "subscriberIds",
        "ifRevision",
      ],
      ["ifRevision"],
    ),
    archive: action(
      "DELETE",
      "/api/issues/{id}",
      ["ifRevision"],
      ["ifRevision"],
    ),
    restore: action(
      "POST",
      "/api/issues/{id}/restore",
      ["ifRevision"],
      ["ifRevision"],
    ),
    claim: action(
      "POST",
      "/api/issues/{id}/claim",
      ["ifRevision"],
      ["ifRevision"],
    ),
    comment: action("POST", "/api/issues/{id}/comments", ["body"], ["body"]),
    evidence: action(
      "POST",
      "/api/issues/{id}/evidence",
      ["kind", "reference", "result", "summary"],
      ["kind", "reference"],
    ),
    attach: action("POST", "/api/issues/{id}/attachments"),
    relate: action("POST", "/api/issues/{id}/relations", [
      "relatedIssueId",
      "url",
      "type",
    ]),
    import: action("POST", "/api/import", ["issues"], ["issues"]),
  },
  projects: {
    create: action(
      "POST",
      "/api/projects",
      [
        "name",
        "summary",
        "description",
        "status",
        "priority",
        "icon",
        "leadId",
        "startDate",
        "targetDate",
        "teamIds",
        "memberIds",
        "labelIds",
        "dependencies",
        "milestones",
      ],
      ["name"],
    ),
    update: action(
      "PATCH",
      "/api/projects/{id}",
      [
        "name",
        "summary",
        "description",
        "status",
        "priority",
        "icon",
        "leadId",
        "startDate",
        "targetDate",
        "teamIds",
        "memberIds",
        "labelIds",
        "ifRevision",
      ],
      ["ifRevision"],
    ),
    archive: action(
      "DELETE",
      "/api/projects/{id}",
      ["ifRevision"],
      ["ifRevision"],
    ),
    restore: action(
      "POST",
      "/api/projects/{id}/restore",
      ["ifRevision"],
      ["ifRevision"],
    ),
    milestone: action(
      "POST",
      "/api/projects/{id}/milestones",
      ["name", "dueDate", "status"],
      ["name"],
    ),
    "post-update": action(
      "POST",
      "/api/projects/{id}/updates",
      ["body", "health"],
      ["body"],
    ),
    depend: action(
      "POST",
      "/api/projects/{id}/dependencies",
      ["dependsOnId", "type"],
      ["dependsOnId"],
    ),
  },
  teams: {
    create: action(
      "POST",
      "/api/teams",
      ["name", "key", "description", "icon", "memberIds"],
      ["name"],
    ),
    update: action(
      "PATCH",
      "/api/teams/{id}",
      [
        "name",
        "description",
        "icon",
        "timezone",
        "estimateType",
        "memberIds",
        "ifRevision",
      ],
      ["ifRevision"],
    ),
    "add-resource": action(
      "POST",
      "/api/teams/{id}/resources",
      ["section", "title", "url"],
      ["title", "url"],
    ),
    "remove-resource": action(
      "DELETE",
      "/api/teams/{id}/resources/{resource_id}",
      ["ifRevision"],
      ["ifRevision"],
    ),
  },
  statuses: {
    create: action(
      "POST",
      "/api/statuses",
      ["teamId", "name", "category", "color"],
      ["name"],
    ),
  },
  labels: {
    create: action(
      "POST",
      "/api/labels",
      ["teamId", "name", "color"],
      ["name"],
    ),
  },
  cycles: {
    create: action(
      "POST",
      "/api/cycles",
      ["teamId", "name", "startsAt", "endsAt", "status", "capacity"],
      ["name", "startsAt", "endsAt"],
    ),
  },
  views: {
    create: action(
      "POST",
      "/api/views",
      [
        "name",
        "description",
        "icon",
        "entity",
        "scope",
        "teamId",
        "filters",
        "display",
        "isFavorite",
      ],
      ["name"],
    ),
    update: action(
      "PATCH",
      "/api/views/{id}",
      [
        "name",
        "description",
        "icon",
        "entity",
        "scope",
        "teamId",
        "filters",
        "display",
        "isFavorite",
        "ifRevision",
      ],
      ["ifRevision"],
    ),
    delete: action("DELETE", "/api/views/{id}", ["ifRevision"], ["ifRevision"]),
  },
  inbox: {
    read: action(
      "POST",
      "/api/notifications/{id}/read",
      ["ifRevision"],
      ["ifRevision"],
    ),
    unread: action(
      "POST",
      "/api/notifications/{id}/unread",
      ["ifRevision"],
      ["ifRevision"],
    ),
    archive: action(
      "POST",
      "/api/notifications/{id}/archive",
      ["ifRevision"],
      ["ifRevision"],
    ),
    "read-all": action("POST", "/api/notifications/read-all"),
    "read-selected": action(
      "POST",
      "/api/notifications/read-selected",
      ["ids"],
      ["ids"],
    ),
    "archive-selected": action(
      "POST",
      "/api/notifications/archive-selected",
      ["ids"],
      ["ids"],
    ),
  },
  preferences: {
    update: action(
      "PATCH",
      "/api/preferences",
      [
        "defaultHome",
        "displayNames",
        "firstDayOfWeek",
        "commentSubmit",
        "theme",
        "fontSize",
        "sidebar",
        "autoAssignToSelf",
        "spelling",
        "ifRevision",
      ],
      ["ifRevision"],
    ),
  },
  settings: {
    update: action(
      "PATCH",
      "/api/settings",
      ["key", "value", "ifRevision"],
      ["key", "ifRevision"],
    ),
  },
  workspace: {
    update: action(
      "PATCH",
      "/api/settings",
      ["name", "icon", "ifRevision"],
      ["ifRevision"],
    ),
  },
  automations: {
    create: action(
      "POST",
      "/api/automations",
      ["teamId", "name", "trigger", "condition", "action"],
      ["name", "trigger", "action"],
    ),
  },
  recurring: {
    create: action(
      "POST",
      "/api/recurring",
      ["teamId", "title", "description", "cadence", "nextRun"],
      ["title"],
    ),
  },
};

export const listFilters: Readonly<Record<string, readonly string[]>> = {
  issues: [
    "availability",
    "unassigned",
    "teamId",
    "projectId",
    "assigneeId",
    "parentId",
    "priority",
    "status",
    "updatedSince",
  ],
  projects: ["status", "priority", "updatedSince"],
  agents: ["teamId"],
  actors: ["teamId"],
  cycles: ["teamId", "status"],
  labels: ["teamId"],
  statuses: ["teamId"],
  views: ["teamId"],
};

function routePattern(template: string): RegExp {
  const escaped = template.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `^${escaped.replace("\\{id\\}", "[^/]+").replace("\\{resource_id\\}", "[^/]+")}$`,
  );
}

export function actionForRoute(
  method: string,
  route: string,
): ActionCommand | undefined {
  for (const group of Object.values(actions))
    for (const definition of Object.values(group))
      if (
        definition.method === method &&
        routePattern(definition.route).test(route)
      )
        return definition;
  return undefined;
}
