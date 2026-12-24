import type { z } from 'zod';

/** Человекочитаемое описание ошибок валидации для JSON-ответа. */
export function formatValidationIssues(error: z.ZodError, rootField = 'body'): string {
  return error.issues
    .map((issue) => {
      const field = issue.path.join('.') || rootField;
      return `${field}: ${issue.message}`;
    })
    .join('; ');
}
