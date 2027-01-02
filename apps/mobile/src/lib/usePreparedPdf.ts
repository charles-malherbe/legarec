import { useState } from 'react';
import type { z } from 'zod';
import { useToast } from '../ui/feedback';
import { usePdf } from '../ui/pdf';
import { api, download } from './api';
import { ApiError } from './client';

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);
type Refusals = Partial<Record<string, string>>;
/** A PDF that the worker writes: asked, then shown once ready, a few seconds at most (billingPdf.ts of the web portal). `refusals`: what a page says otherwise. */
export function usePreparedPdf() {
  const toast = useToast();
  const show = usePdf();
  const [pending, setPending] = useState<string | null>(null);
  const prepare = async (
    title: string,
    key: string,
    schema: z.ZodType<{ id: string }>,
    ask: string,
    body: unknown,
    fileOf: (id: string) => string,
    refusals: Refusals = {},
  ) => {
    setPending(key);
    try {
      const { id } = await api(schema, ask, { method: 'POST', ...(body === undefined ? {} : { body }) });
      for (let attempt = 0; attempt < 60; attempt += 1) {
        try {
          const { bytes, name } = await download(fileOf(id));
          show({ bytes, name, title });
          return;
        } catch (error) {
          if (codeOf(error) !== 'NOT_READY') throw error;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
      toast({ tone: 'danger', message: 'Le PDF n’est pas prêt. Réessayez dans un instant.' });
    } catch (error) {
      toast({
        tone: 'danger',
        message:
          refusals[codeOf(error) ?? ''] ??
          (codeOf(error) === 'FIRM_INCOMPLETE'
            ? 'Des valeurs du cabinet sont encore vides ou entre crochets (Paramètres › Cabinet) : complétez-les avant le PDF.'
            : 'Le PDF n’a pas pu être préparé. Réessayez dans un instant.'),
      });
    } finally {
      setPending(null);
    }
  };
  return { prepare, pending };
}
