import { HttpError } from '../lib/http-error.js';
import { slugSchema } from '../schemas/qr.schema.js';
import { formatValidationIssues } from '../schemas/validation.js';

/** Валидирует slug из параметров URL; при ошибке бросает 400 INVALID_SLUG. */
export function parseSlugParam(raw: unknown): string {
  const result = slugSchema.safeParse(raw);
  if (!result.success) {
    throw new HttpError(400, 'INVALID_SLUG', formatValidationIssues(result.error, 'slug'));
  }
  return result.data;
}
