import { download, saveFile } from '@legarec/platform';
import { useToast } from '@legarec/ui';
import { useState } from 'react';

/**
 * « Exporter » of a list: the API builds the CSV from what this person reads, writes it in the audit log, and names it
 * without any personal data. With a body, the search typed stays out of the URL.
 */
export function useExport(): { exporting: boolean; exportFile: (path: string, body?: unknown) => Promise<void> } {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const exportFile = async (path: string, body?: unknown) => {
    if (exporting) return;
    setExporting(true);
    try {
      const { blob, name } = await download(path, body);
      saveFile(blob, name);
    } catch {
      toast({ message: 'L’export n’a pas pu être préparé. Réessayez dans un instant.' });
    } finally {
      setExporting(false);
    }
  };
  return { exporting, exportFile };
}
