import { useState } from 'react';
import { useToast } from '../ui/feedback';
import { openFile } from './files';

/** « Exporter » (exportFile.ts of the web portal): the API builds the file and writes it in the audit log, the phone opens it. */
export function useExport() {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const exportFile = async (path: string, body?: unknown) => {
    setExporting(true);
    try {
      await openFile(path, body);
    } catch {
      toast({ tone: 'danger', message: 'L’export n’a pas pu être préparé. Réessayez dans un instant.' });
    } finally {
      setExporting(false);
    }
  };
  return { exporting, exportFile };
}
