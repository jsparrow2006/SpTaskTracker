import { z } from 'zod';
import { normalizeProjectPrefix, PREFIX_ERROR, GRANTABLE_MEMBER_CAPABILITIES, MEMBER_DEFAULT_CAPABILITIES } from '@sptt/shared';

export const projectNameSchema = z.string().trim().min(1).max(100);
export const prefixSchema = z
  .string()
  .transform((value) => normalizeProjectPrefix(value) ?? '')
  .refine((value) => value.length > 0, PREFIX_ERROR);
/** Префикс ключей документации — тот же формат, что у префикса задач. */
export const docsPrefixSchema = prefixSchema;

export const titleSchema = z.string().trim().min(1).max(200);
export const descriptionSchema = z.string().max(50_000);
export const statusNameSchema = z.string().trim().min(1).max(50);
export const typeNameSchema = z.string().trim().min(1).max(40);
export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Цвет должен быть в формате #RRGGBB');
export const versionNameSchema = z.string().trim().min(1).max(50);
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата должна быть в формате YYYY-MM-DD');
export const documentTitleSchema = z.string().trim().min(1).max(200);
export const documentContentSchema = z.string().max(500_000);

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Некорректный email'),
  password: z.string().min(1).max(128),
});

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Некорректный email'),
  username: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[A-Za-z0-9._-]+$/, 'Только буквы, цифры, точки, дефис и подчёркивание'),
  password: z.string().min(8).max(128),
});

export const projectCreateSchema = z.object({
  name: projectNameSchema,
  prefix: prefixSchema,
  docsPrefix: docsPrefixSchema.optional(),
});

export const projectPatchSchema = z.object({
  name: projectNameSchema.optional(),
  prefix: prefixSchema.optional(),
  docsPrefix: docsPrefixSchema.optional(),
});

export const invitationCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email('Некорректный email'),
  role: z.enum(['admin', 'member', 'viewer']),
});

export const memberAddSchema = z.object({
  login: z.string().trim().min(1).max(240),
  role: z.enum(['admin', 'member', 'viewer']),
});

export const memberRoleSchema = z.object({
  role: z.enum(['owner', 'admin', 'member', 'viewer']),
});

export const permissionsSchema = z.object({
  capabilities: z.array(z.enum([...GRANTABLE_MEMBER_CAPABILITIES] as [string, ...string[]])),
});

export const statusCreateSchema = z.object({
  name: statusNameSchema,
  isDone: z.boolean().optional(),
});

export const statusPatchSchema = z.object({
  name: statusNameSchema.optional(),
  isDone: z.boolean().optional(),
});

export const reorderSchema = z.object({
  ids: z.array(z.string().uuid()).min(1),
});

export const typeCreateSchema = z.object({
  name: typeNameSchema,
  color: colorSchema,
});

export const typePatchSchema = z.object({
  name: typeNameSchema.optional(),
  color: colorSchema.optional(),
});

export const versionCreateSchema = z.object({
  name: versionNameSchema,
  status: z.enum(['development', 'released']).optional(),
  releaseDate: dateSchema.nullable().optional(),
});

export const versionPatchSchema = z.object({
  name: versionNameSchema.optional(),
  status: z.enum(['development', 'released']).optional(),
  releaseDate: dateSchema.nullable().optional(),
});

export const taskCreateSchema = z.object({
  title: titleSchema,
  descriptionMd: descriptionSchema.optional(),
  statusId: z.string().uuid().optional(),
  typeId: z.string().uuid().optional(),
  parentId: z.string().uuid().nullish(),
  versionId: z.string().uuid().nullish(),
  assigneeId: z.string().uuid().nullish(),
});

export const taskPatchSchema = z
  .object({
    title: titleSchema.optional(),
    descriptionMd: descriptionSchema.optional(),
    statusId: z.string().uuid().optional(),
    typeId: z.string().uuid().optional(),
    versionId: z.string().uuid().nullish(),
    assigneeId: z.string().uuid().nullish(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Нет полей для обновления');

export const taskMoveSchema = z.object({
  statusId: z.string().uuid(),
  index: z.number().int().min(0),
});

export const attachDocumentSchema = z.object({
  documentId: z.string().uuid(),
});

export const commentBodySchema = z
  .string()
  .trim()
  .min(1, 'Комментарий не может быть пустым')
  .max(20_000, 'Комментарий длиннее 20 000 символов');

export const commentCreateSchema = z.object({
  bodyMd: commentBodySchema,
});

export const commentPatchSchema = z.object({
  bodyMd: commentBodySchema,
});

export const sectionNameSchema = z.string().trim().min(1, 'Введите название раздела').max(100);

export const documentSectionCreateSchema = z.object({
  name: sectionNameSchema,
});

export const documentSectionPatchSchema = z
  .object({ name: sectionNameSchema.optional() })
  .refine((value) => Object.keys(value).length > 0, 'Нет полей для обновления');

/** Раздел документа: `null` — «без раздела», отсутствие поля — не менять. */
const sectionIdSchema = z.string().uuid().nullable();

export const documentCreateSchema = z.object({
  title: documentTitleSchema,
  contentMd: documentContentSchema.optional(),
  sectionId: sectionIdSchema.optional(),
});

export const documentPutSchema = z.object({
  title: documentTitleSchema,
  contentMd: documentContentSchema,
  sectionId: sectionIdSchema.optional(),
  version: z.number().int().positive(),
});

/**
 * Значения фильтров пресета. ID-поля — строки: состав колонок/версий/
 * исполнителей проверяется клиентом, сервер хранит набор как есть.
 */
export const taskFilterValuesSchema = z.object({
  query: z.string().max(200).default(''),
  statusId: z.string().max(64).default(''),
  assigneeId: z.string().max(64).default(''),
  versionId: z.string().max(64).default(''),
  sort: z.enum(['key', 'title', 'updated']).default('key'),
});

export const filterPresetCreateSchema = z.object({
  name: z.string().trim().min(1, 'Введите название пресета').max(50),
  filters: taskFilterValuesSchema,
});

export const filterPresetPatchSchema = z
  .object({
    name: z.string().trim().min(1, 'Введите название пресета').max(50).optional(),
    filters: taskFilterValuesSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Нет полей для обновления');

export const MEMBER_CAPABILITY_VALUES: readonly string[] = MEMBER_DEFAULT_CAPABILITIES;

export const firstIssue = (error: z.ZodError): string => error.issues[0]?.message ?? 'Некорректные данные';

/**
 * Ошибки валидации, разложенные по полям формы.
 *
 * `error` — общее сообщение (первое), `fields` — сообщение для каждого поля по
 * имени из zod-пути (`{ email: 'Некорректный email' }`). Клиент рисует
 * `fields` под соответствующим инпутом.
 */
export function validationPayload(
  error: z.ZodError,
): { error: string; fields: Record<string, string> } {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '_');
    if (!(key in fields)) fields[key] = issue.message;
  }
  return { error: firstIssue(error), fields };
}
