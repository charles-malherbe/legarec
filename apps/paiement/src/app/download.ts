import { ApiError, download, saveFile } from '@legarec/platform';
import { useToast } from '@legarec/ui';

/** Saves a file of the case; `missing` is said when the API has none to give (404), a retry otherwise. */
export function useDownload() {
  const toast = useToast();
  return async (path: string, missing = 'Ce document n’est pas disponible.') => {
    try {
      const { blob, name } = await download(path);
      saveFile(blob, name);
    } catch (error) {
      const absent = error instanceof ApiError && error.status === 404;
      toast({ message: absent ? missing : 'Le téléchargement n’a pas abouti. Réessayez dans un instant.', tone: absent ? 'info' : 'danger' });
    }
  };
}
