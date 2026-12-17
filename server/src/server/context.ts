import type { Db } from '../db/sqlite.js';
import { ProjectRepository, MemberRepository } from '../db/projects.js';
import { StatusRepository } from '../db/statuses.js';
import { TypeRepository } from '../db/taskTypes.js';
import { VersionRepository } from '../db/versions.js';
import { TaskRepository } from '../db/tasks.js';
import { DocumentRepository } from '../db/documents.js';
import { DocumentSectionRepository } from '../db/documentSections.js';
import { CommentRepository } from '../db/comments.js';
import { FileRepository } from '../db/files.js';
import { InvitationRepository } from '../db/invitations.js';
import { AppInvitationRepository } from '../db/appInvitations.js';
import { McpTokenRepository } from '../db/mcpTokens.js';
import { FilterPresetRepository } from '../db/filterPresets.js';
import { UserRepository, SessionRepository } from '../db/users.js';

export interface Repositories {
  db: Db;
  users: UserRepository;
  sessions: SessionRepository;
  projects: ProjectRepository;
  members: MemberRepository;
  statuses: StatusRepository;
  types: TypeRepository;
  versions: VersionRepository;
  tasks: TaskRepository;
  documents: DocumentRepository;
  documentSections: DocumentSectionRepository;
  comments: CommentRepository;
  files: FileRepository;
  invitations: InvitationRepository;
  appInvitations: AppInvitationRepository;
  mcpTokens: McpTokenRepository;
  filterPresets: FilterPresetRepository;
}

export function createRepositories(db: Db): Repositories {
  const users = new UserRepository(db);
  const sessions = new SessionRepository(db);
  const projects = new ProjectRepository(db);
  const members = new MemberRepository(db);
  const statuses = new StatusRepository(db);
  const types = new TypeRepository(db);
  const versions = new VersionRepository(db);
  const tasks = new TaskRepository(db, statuses, types, versions);
  const documents = new DocumentRepository(db);
  const documentSections = new DocumentSectionRepository(db);
  const comments = new CommentRepository(db);
  const files = new FileRepository(db);
  const invitations = new InvitationRepository(db);
  const appInvitations = new AppInvitationRepository(db);
  const mcpTokens = new McpTokenRepository(db);
  const filterPresets = new FilterPresetRepository(db);

  return {
    db,
    users,
    sessions,
    projects,
    members,
    statuses,
    types,
    versions,
    tasks,
    documents,
    documentSections,
    comments,
    files,
    invitations,
    appInvitations,
    mcpTokens,
    filterPresets,
  };
}
