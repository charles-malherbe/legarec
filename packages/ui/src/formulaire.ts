import { useState, type FormEvent } from 'react';
import type { z } from 'zod';

/**
 * A form checked by a Zod schema of the contracts (19/12/2026, in place of `@mantine/form`): the values, one error per
 * field (the first one the schema gives), checked when it is sent; changing a field forgets its error.
 */
export function useFormulaire<T extends Record<string, unknown>>(schema: z.ZodType, initial: T) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof T, string>>>({});
  const setFieldValue = <K extends keyof T>(field: K, value: T[K]) => {
    setValues((now) => ({ ...now, [field]: value }));
    setErrors((now) => {
      if (!(field in now)) return now;
      const { [field]: _gone, ...rest } = now;
      return rest as Partial<Record<keyof T, string>>;
    });
  };
  /** Checks the values; sends them only when the schema takes them. */
  const onSubmit = (send: (values: T) => void | Promise<void>) => (event?: FormEvent) => {
    event?.preventDefault();
    const checked = schema.safeParse(values);
    if (checked.success) {
      setErrors({});
      void send(values);
      return;
    }
    const found: Partial<Record<keyof T, string>> = {};
    for (const issue of checked.error.issues) {
      const field = issue.path[0] as keyof T | undefined;
      if (field !== undefined && found[field] === undefined) found[field] = issue.message;
    }
    setErrors(found);
  };
  return { values, errors, setFieldValue, onSubmit };
}
