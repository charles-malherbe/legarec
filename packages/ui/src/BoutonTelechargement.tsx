import { DownloadTrigger, type DownloadTriggerData } from '@mantine/core';
import { Bouton, type BoutonProps } from './Bouton';

export interface BoutonTelechargementProps extends Omit<BoutonProps, 'onPress' | 'href' | 'type' | 'loading'> {
  /**
   * What is saved: a text, a `Blob`, a `File`, or a function that gives one once pressed (a file asked of the API). A `File`
   * gives its own name when `fileName` is absent.
   */
  data: DownloadTriggerData;
  /** File names are generated identifiers: no personal data, no access code. */
  fileName?: string;
  /** For a text: « text/csv;charset=utf-8 », « application/json ». */
  mimeType?: string;
  /** The file could not be had (the API refused, the network failed): say it, nothing is saved. */
  onError?: (error: unknown) => void;
}

/**
 * A button that saves a file (19/12/2026, « Mettre en place DownloadTrigger Mantine »): the `DownloadTrigger` of Mantine, drawn
 * as `Bouton`, busy while a file asked of the API is on its way.
 */
export function BoutonTelechargement({ data, fileName, mimeType, onError, icon = 'download', ...button }: BoutonTelechargementProps) {
  return (
    <DownloadTrigger data={data} fileName={fileName} mimeType={mimeType} onError={onError}>
      {({ download, loading }) => <Bouton {...button} icon={icon} loading={loading} onPress={() => download()} />}
    </DownloadTrigger>
  );
}
