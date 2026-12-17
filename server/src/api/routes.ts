import type { FastifyInstance } from 'fastify';
import type { Repositories } from '../server/context.js';
import { registerProjectRoutes } from './projects.js';
import { registerBoardRoutes } from './board.js';
import { registerTaskRoutes } from './tasks.js';
import { registerDocumentRoutes } from './documents.js';
import { registerCommentRoutes } from './comments.js';
import { registerFileRoutes } from './files.js';
import { registerFilterPresetRoutes } from './filterPresets.js';

export function registerApiRoutes(app: FastifyInstance, repos: Repositories): void {
  registerProjectRoutes(app, repos);
  registerBoardRoutes(app, repos);
  registerTaskRoutes(app, repos);
  registerDocumentRoutes(app, repos);
  registerCommentRoutes(app, repos);
  registerFileRoutes(app, repos);
  registerFilterPresetRoutes(app, repos);
}
