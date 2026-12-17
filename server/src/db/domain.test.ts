import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from './sqlite.js';
import { ProjectRepository, MemberRepository } from './projects.js';
import { StatusRepository } from './statuses.js';
import { TypeRepository } from './taskTypes.js';
import { VersionRepository } from './versions.js';
import { TaskRepository } from './tasks.js';
import { DocumentRepository, VersionConflictError } from './documents.js';
import { InvitationRepository, INVITATION_TTL_MS } from './invitations.js';
import { getProjectAccess, requireCapability } from '../access/projectAccess.js';
import { ApiError } from '../api/errors.js';

interface Ctx {
  db: Db;
  projects: ProjectRepository;
  members: MemberRepository;
  statuses: StatusRepository;
  types: TypeRepository;
  versions: VersionRepository;
  tasks: TaskRepository;
  documents: DocumentRepository;
  invitations: InvitationRepository;
  ownerId: string;
  projectId: string;
}

function makeUser(db: Db, email: string, username: string): string {
  const id = `user-${username}`;
  db.prepare(
    'INSERT INTO users (id, email, username, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, email, username, 'scrypt$16384$8$1$00$00', Date.now());
  return id;
}

describe('domain repositories', () => {
  let ctx: Ctx;

  beforeEach(() => {
    const db = openDatabase(':memory:');
    const projects = new ProjectRepository(db);
    const members = new MemberRepository(db);
    const statuses = new StatusRepository(db);
    const types = new TypeRepository(db);
    const versions = new VersionRepository(db);
    const tasks = new TaskRepository(db, statuses, types, versions);
    const documents = new DocumentRepository(db);
    const invitations = new InvitationRepository(db);

    const ownerId = makeUser(db, 'owner@example.com', 'owner');
    const project = projects.create({ name: 'Tracker', prefix: 'SPT', createdBy: ownerId });

    ctx = {
      db,
      projects,
      members,
      statuses,
      types,
      versions,
      tasks,
      documents,
      invitations,
      ownerId,
      projectId: project.id,
    };
  });

  afterEach(() => {
    ctx.db.close();
  });

  it('creates project defaults in one transaction', () => {
    const statuses = ctx.statuses.list(ctx.projectId);
    expect(statuses.map((status) => status.name)).toEqual([
      'Open',
      'In Progress',
      'Testing',
      'Done',
    ]);
    expect(statuses.filter((status) => status.is_done === 1)).toHaveLength(1);
    expect(statuses.at(-1)?.name).toBe('Done');

    const types = ctx.types.list(ctx.projectId);
    expect(types.map((type) => type.name)).toEqual([
      'Задача',
      'Баг',
      'Story',
      'Улучшение',
    ]);
    expect(types.find((type) => type.name === 'Story')?.color).toBe('#A855F7');

    expect(ctx.versions.list(ctx.projectId)).toEqual([]);
    expect(ctx.members.findRole(ctx.projectId, ctx.ownerId)).toBe('owner');
    expect(ctx.projects.listForUser(ctx.ownerId)).toHaveLength(1);
  });

  it('rejects duplicate prefixes case-insensitively', () => {
    expect(() =>
      ctx.projects.create({ name: 'Another', prefix: 'spt', createdBy: ctx.ownerId }),
    ).toThrow();
    expect(ctx.projects.findByPrefix('spt')?.prefix).toBe('SPT');
  });

  it('issues task numbers sequentially and never reuses them', () => {
    const first = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Первая',
      createdBy: ctx.ownerId,
    });
    const second = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Вторая',
      createdBy: ctx.ownerId,
    });
    expect(first.number).toBe(1);
    expect(second.number).toBe(2);

    ctx.tasks.delete(ctx.projectId, first.id);
    const third = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Третья',
      createdBy: ctx.ownerId,
    });
    expect(third.number).toBe(3);
  });

  it('creates a subtask under a root task with the parent status by default', () => {
    const parent = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Story',
      typeId: ctx.types.list(ctx.projectId).find((type) => type.name === 'Story')?.id,
      statusId: ctx.statuses.list(ctx.projectId)[1]?.id,
      createdBy: ctx.ownerId,
    });
    const subtask = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Сабтаска',
      parentId: parent.id,
      createdBy: ctx.ownerId,
    });

    expect(subtask.parent_task_id).toBe(parent.id);
    expect(subtask.status_id).toBe(parent.status_id);
    expect(subtask.number).toBe(2);
    expect(ctx.tasks.countSubtasks(parent.id)).toBe(1);

    const items = ctx.tasks.listForProject(ctx.projectId);
    const parentItem = items.find((item) => item.id === parent.id);
    expect(parentItem?.subtask_count).toBe(1);
    expect(parentItem?.done_subtask_count).toBe(0);
  });

  it('counts parent progress by the subtasks own statuses, not the parent status', () => {
    const parent = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Родитель',
      statusId: ctx.statuses.list(ctx.projectId)[0]?.id,
      createdBy: ctx.ownerId,
    });
    const subtask = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Сабтаска',
      parentId: parent.id,
      createdBy: ctx.ownerId,
    });
    const doneStatus = ctx.statuses.list(ctx.projectId).find((status) => status.is_done === 1);
    expect(doneStatus).toBeDefined();

    const before = ctx.tasks.listForProject(ctx.projectId).find((item) => item.id === parent.id);
    expect(before?.subtask_count).toBe(1);
    expect(before?.done_subtask_count).toBe(0);

    // Родитель остаётся в работе, а сабтаска в финальной колонке → прогресс 1/1.
    ctx.tasks.move(ctx.projectId, subtask.id, { statusId: doneStatus!.id, index: 0 });
    const after = ctx.tasks.listForProject(ctx.projectId).find((item) => item.id === parent.id);
    expect(after?.done_subtask_count).toBe(1);
  });

  it('refuses a subtask under another subtask', () => {
    const parent = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Parent',
      createdBy: ctx.ownerId,
    });
    const child = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Child',
      parentId: parent.id,
      createdBy: ctx.ownerId,
    });

    expect(() =>
      ctx.tasks.create({
        projectId: ctx.projectId,
        title: 'Grandchild',
        parentId: child.id,
        createdBy: ctx.ownerId,
      }),
    ).toThrow();
  });

  it('moves cards within and between columns with renumbering', () => {
    const statuses = ctx.statuses.list(ctx.projectId);
    const open = statuses[0];
    const testing = statuses[2];
    if (!open || !testing) throw new Error('нет колонок');

    const a = ctx.tasks.create({ projectId: ctx.projectId, title: 'A', createdBy: ctx.ownerId });
    const b = ctx.tasks.create({ projectId: ctx.projectId, title: 'B', createdBy: ctx.ownerId });
    const c = ctx.tasks.create({ projectId: ctx.projectId, title: 'C', createdBy: ctx.ownerId });

    // A B C → B A C
    ctx.tasks.move(ctx.projectId, a.id, { statusId: open.id, index: 1 });
    let column = ctx.tasks
      .listForProject(ctx.projectId)
      .filter((task) => task.status_id === open.id)
      .sort((x, y) => x.position - y.position);
    expect(column.map((task) => task.title)).toEqual(['B', 'A', 'C']);
    expect(column.map((task) => task.position)).toEqual([0, 1, 2]);

    // B A C → B C A
    ctx.tasks.move(ctx.projectId, a.id, { statusId: open.id, index: 2 });
    column = ctx.tasks
      .listForProject(ctx.projectId)
      .filter((task) => task.status_id === open.id)
      .sort((x, y) => x.position - y.position);
    expect(column.map((task) => task.title)).toEqual(['B', 'C', 'A']);

    // A переходит в Testing на первую позицию; Open перенумеровывается.
    ctx.tasks.move(ctx.projectId, a.id, { statusId: testing.id, index: 0 });
    const openTitles = ctx.tasks
      .listForProject(ctx.projectId)
      .filter((task) => task.status_id === open.id)
      .sort((x, y) => x.position - y.position)
      .map((task) => task.title);
    const testingTitles = ctx.tasks
      .listForProject(ctx.projectId)
      .filter((task) => task.status_id === testing.id)
      .sort((x, y) => x.position - y.position)
      .map((task) => task.title);
    expect(openTitles).toEqual(['B', 'C']);
    expect(testingTitles).toEqual(['A']);
    expect(c.id).toBeTruthy();
  });

  it('keeps subtask status independent from the parent', () => {
    const statuses = ctx.statuses.list(ctx.projectId);
    const open = statuses[0];
    const done = statuses[3];
    if (!open || !done) throw new Error('нет колонок');

    const parent = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Parent',
      statusId: open.id,
      createdBy: ctx.ownerId,
    });
    const subtask = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Sub',
      parentId: parent.id,
      createdBy: ctx.ownerId,
    });

    ctx.tasks.move(ctx.projectId, subtask.id, { statusId: done.id, index: 0 });

    expect(ctx.tasks.findById(ctx.projectId, subtask.id)?.status_id).toBe(done.id);
    expect(ctx.tasks.findById(ctx.projectId, parent.id)?.status_id).toBe(open.id);
  });

  it('deletes a parent with all subtasks', () => {
    const parent = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Parent',
      createdBy: ctx.ownerId,
    });
    ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Sub 1',
      parentId: parent.id,
      createdBy: ctx.ownerId,
    });
    ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'Sub 2',
      parentId: parent.id,
      createdBy: ctx.ownerId,
    });

    expect(ctx.tasks.listForProject(ctx.projectId)).toHaveLength(3);
    expect(ctx.tasks.delete(ctx.projectId, parent.id)).toBe(true);
    expect(ctx.tasks.listForProject(ctx.projectId)).toHaveLength(0);
  });

  it('requires a target column when deleting a used status', () => {
    const statuses = ctx.statuses.list(ctx.projectId);
    const open = statuses[0];
    const inProgress = statuses[1];
    if (!open || !inProgress) throw new Error('нет колонок');

    ctx.tasks.create({ projectId: ctx.projectId, title: 'A', statusId: open.id, createdBy: ctx.ownerId });

    expect(ctx.statuses.delete(ctx.projectId, open.id)).toBe(false);
    expect(ctx.statuses.delete(ctx.projectId, open.id, inProgress.id)).toBe(true);
    expect(ctx.statuses.findById(ctx.projectId, open.id)).toBeUndefined();
    expect(ctx.tasks.listForProject(ctx.projectId)[0]?.status_id).toBe(inProgress.id);
  });

  it('refuses deleting the last status and last type', () => {
    const statuses = ctx.statuses.list(ctx.projectId);
    for (const status of statuses.slice(0, -1)) {
      expect(ctx.statuses.delete(ctx.projectId, status.id, statuses.at(-1)?.id)).toBe(true);
    }
    expect(ctx.statuses.delete(ctx.projectId, statuses.at(-1)!.id)).toBe(false);

    const types = ctx.types.list(ctx.projectId);
    for (const type of types.slice(0, -1)) {
      expect(ctx.types.delete(ctx.projectId, type.id, types.at(-1)?.id)).toBe(true);
    }
    expect(ctx.types.delete(ctx.projectId, types.at(-1)!.id)).toBe(false);
  });

  it('reassigns tasks when deleting a used type', () => {
    const types = ctx.types.list(ctx.projectId);
    const taskType = types[0];
    const bugType = types[1];
    if (!taskType || !bugType) throw new Error('нет типов');

    ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'A',
      typeId: taskType.id,
      createdBy: ctx.ownerId,
    });

    expect(ctx.types.delete(ctx.projectId, taskType.id)).toBe(false);
    expect(ctx.types.delete(ctx.projectId, taskType.id, bugType.id)).toBe(true);
    expect(ctx.tasks.listForProject(ctx.projectId)[0]?.type_id).toBe(bugType.id);
  });

  it('creates, updates and unbinds versions without deleting tasks', () => {
    const version = ctx.versions.create(ctx.projectId, {
      name: 'v1.0.0',
      createdBy: ctx.ownerId,
      releaseDate: '2026-03-01',
    });
    expect(version.status).toBe('development');

    const task = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'A',
      versionId: version.id,
      createdBy: ctx.ownerId,
    });
    expect(ctx.versions.countTasks(ctx.projectId, version.id)).toBe(1);

    const updated = ctx.versions.update(ctx.projectId, version.id, {
      name: 'v1.1.0',
      status: 'released',
    });
    expect(updated?.name).toBe('v1.1.0');
    expect(updated?.status).toBe('released');
    expect(ctx.tasks.findById(ctx.projectId, task.id)?.version_id).toBe(version.id);

    expect(ctx.versions.delete(ctx.projectId, version.id)).toBe(true);
    expect(ctx.versions.findById(ctx.projectId, version.id)).toBeUndefined();
    expect(ctx.tasks.findById(ctx.projectId, task.id)).toBeDefined();
    expect(ctx.tasks.findById(ctx.projectId, task.id)?.version_id).toBeNull();
  });

  it('isolates versions between projects', () => {
    const other = ctx.projects.create({ name: 'Other', prefix: 'OTH', createdBy: ctx.ownerId });
    const version = ctx.versions.create(ctx.projectId, {
      name: 'v1',
      createdBy: ctx.ownerId,
    });

    expect(ctx.versions.findById(other.id, version.id)).toBeUndefined();
    expect(() =>
      ctx.tasks.create({
        projectId: other.id,
        title: 'X',
        versionId: version.id,
        createdBy: ctx.ownerId,
      }),
    ).toThrow();
  });

  it('stores member grants only for the member role and keeps them on role change', () => {
    const memberId = makeUser(ctx.db, 'member@example.com', 'member');
    ctx.members.add(ctx.projectId, memberId, 'member');

    expect(ctx.members.getGrants(ctx.projectId, memberId)).toEqual([]);

    ctx.members.setGrants(ctx.projectId, memberId, ['task.delete'], ctx.ownerId);
    expect(ctx.members.getGrants(ctx.projectId, memberId)).toEqual(['task.delete']);

    const access = getProjectAccess(ctx.db, ctx.projectId, memberId);
    expect(access?.role).toBe('member');
    expect(access?.grants).toEqual(['task.delete']);
    expect(() => requireCapability(access!, 'task.delete')).not.toThrow();
    expect(() => requireCapability(access!, 'doc.delete')).toThrow(ApiError);

    ctx.members.updateRole(ctx.projectId, memberId, 'viewer');
    const asViewer = getProjectAccess(ctx.db, ctx.projectId, memberId);
    expect(asViewer?.grants).toEqual([]);
    expect(() => requireCapability(asViewer!, 'task.delete')).toThrow(ApiError);

    ctx.members.updateRole(ctx.projectId, memberId, 'member');
    const backToMember = getProjectAccess(ctx.db, ctx.projectId, memberId);
    expect(backToMember?.grants).toEqual(['task.delete']);

    ctx.members.remove(ctx.projectId, memberId);
    expect(getProjectAccess(ctx.db, ctx.projectId, memberId)).toBeNull();
  });

  it('returns null access for outsiders and throws 403 without capability', () => {
    const outsiderId = makeUser(ctx.db, 'out@example.com', 'out');
    expect(getProjectAccess(ctx.db, ctx.projectId, outsiderId)).toBeNull();

    const access = getProjectAccess(ctx.db, ctx.projectId, ctx.ownerId);
    expect(access?.role).toBe('owner');
    expect(() => requireCapability(access!, 'project.delete')).not.toThrow();

    const memberAccess = {
      projectId: ctx.projectId,
      userId: 'someone',
      role: 'member' as const,
      grants: [],
    };
    expect(() => requireCapability(memberAccess, 'task.delete')).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('transfers ownership atomically and keeps a single owner', () => {
    const memberId = makeUser(ctx.db, 'member@example.com', 'member');
    ctx.members.add(ctx.projectId, memberId, 'member');

    expect(ctx.members.transferOwner(ctx.projectId, ctx.ownerId, memberId)).toBe(true);
    expect(ctx.members.findRole(ctx.projectId, ctx.ownerId)).toBe('admin');
    expect(ctx.members.findRole(ctx.projectId, memberId)).toBe('owner');

    const owners = ctx.db
      .prepare(
        "SELECT COUNT(*) AS n FROM project_members WHERE project_id = ? AND role = 'owner'",
      )
      .get(ctx.projectId) as { n: number };
    expect(owners.n).toBe(1);
  });

  it('documents use optimistic locking and same-project attachments', () => {
    const doc = ctx.documents.create(ctx.projectId, {
      title: 'Статья',
      contentMd: '# Hello',
      createdBy: ctx.ownerId,
    });
    expect(doc.version).toBe(1);

    const saved = ctx.documents.update(ctx.projectId, doc.id, {
      title: 'Статья 2',
      contentMd: '# Hello world',
      expectedVersion: 1,
      updatedBy: ctx.ownerId,
    });
    expect(saved?.version).toBe(2);

    expect(() =>
      ctx.documents.update(ctx.projectId, doc.id, {
        title: 'Конфликт',
        contentMd: 'x',
        expectedVersion: 1,
        updatedBy: ctx.ownerId,
      }),
    ).toThrow(VersionConflictError);

    const task = ctx.tasks.create({
      projectId: ctx.projectId,
      title: 'A',
      createdBy: ctx.ownerId,
    });
    expect(ctx.documents.attach(ctx.projectId, task.id, doc.id, ctx.ownerId)).toBe(true);
    expect(ctx.documents.attach(ctx.projectId, task.id, doc.id, ctx.ownerId)).toBe(false);
    expect(ctx.documents.listForTask(task.id)).toHaveLength(1);

    const other = ctx.projects.create({ name: 'Other', prefix: 'OTH', createdBy: ctx.ownerId });
    const otherTask = ctx.tasks.create({
      projectId: other.id,
      title: 'X',
      createdBy: ctx.ownerId,
    });
    expect(ctx.documents.attach(other.id, otherTask.id, doc.id, ctx.ownerId)).toBe(false);
  });

  it('invitations store only the token hash and transition through statuses', () => {
    const hash = 'a'.repeat(64);
    const row = ctx.invitations.create({
      projectId: ctx.projectId,
      email: 'new@example.com',
      role: 'member',
      tokenHash: hash,
      invitedBy: ctx.ownerId,
      expiresAt: Date.now() + INVITATION_TTL_MS,
    });

    expect(ctx.invitations.findByTokenHash(hash)?.id).toBe(row.id);
    expect(ctx.invitations.findByTokenHash('b'.repeat(64))).toBeUndefined();
    expect(ctx.invitations.hasActiveForEmail(ctx.projectId, 'NEW@example.com')).toBe(true);

    expect(ctx.invitations.revoke(ctx.projectId, row.id)).toBe(true);
    const revoked = ctx.invitations.findByTokenHash(hash)!;
    expect(revoked.revoked_at).not.toBeNull();
    expect(ctx.invitations.hasActiveForEmail(ctx.projectId, 'new@example.com')).toBe(false);

    const listed = ctx.invitations.listForProject(ctx.projectId);
    expect(listed[0]?.status).toBe('revoked');
    expect(listed[0]?.invitedByUsername).toBe('owner');
  });

  it('marks an invitation accepted only once', () => {
    const hash = 'c'.repeat(64);
    const row = ctx.invitations.create({
      projectId: ctx.projectId,
      email: 'x@example.com',
      role: 'viewer',
      tokenHash: hash,
      invitedBy: ctx.ownerId,
      expiresAt: Date.now() + INVITATION_TTL_MS,
    });

    const userId = makeUser(ctx.db, 'x@example.com', 'xuser');
    ctx.invitations.markAccepted(row.id, userId);
    ctx.invitations.markAccepted(row.id, userId);

    const after = ctx.invitations.findByTokenHash(hash)!;
    expect(after.accepted_by).toBe(userId);
    expect(ctx.invitations.listForProject(ctx.projectId)[0]?.status).toBe('accepted');
  });
});
