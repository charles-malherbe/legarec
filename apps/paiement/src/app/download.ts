import { ApiError, download } from '@legarec/platform';
import { useApercuPdf, useToast } from '@legarec/ui';

/** Shows a file of the case, where « Télécharger » saves it; `missing` is said when the API has none to give (404), a retry otherwise. */
export function useDownload() {
  const toast = useToast();
  const show = useApercuPdf();
  return async (path: string, missing = 'Ce document n’est pas disponible.') => {
    try {
      const { blob, name } = await download(path);
      show({ blob, name, title: name });
    } catch (error) {
      const absent = error instanceof ApiError && error.status === 404;
      toast({ message: absent ? missing : 'Le téléchargement n’a pas abouti. Réessayez dans un instant.', tone: absent ? 'info' : 'danger' });
    }
  };
}
