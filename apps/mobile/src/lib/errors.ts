import type { z } from 'zod';

/** What is wrong in a form, field by field: the texts of the contracts. */
export const errorsOf = (error: z.ZodError): Record<string, string> =>
  Object.fromEntries(error.issues.toReversed().map((issue) => [issue.path.join('.'), issue.message]));
