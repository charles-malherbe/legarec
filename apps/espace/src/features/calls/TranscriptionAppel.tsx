import { callTranscript } from '@legarec/contracts';
import { useFenetre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useApi } from '../../app/data';

/**
 * The transcription of a call (question 396, 11/12/2026), read from the API (`GET /calls/transcripts/:id`: the Director and
 * the manager, each reading audited) when its window opens; nothing is kept in the browser.
 */
function TranscriptionAppel({ id }: { id: string }) {
  const { data, isError } = useApi(callTranscript, `/calls/transcripts/${encodeURIComponent(id)}`);
  if (isError)
    return (
      <p className={layout.hint} role="status">
        Transcription indisponible.
      </p>
    );
  if (!data)
    return (
      <p className={layout.hint} role="status">
        Chargement de la transcription…
      </p>
    );
  return (
    <div className={layout.text}>
      {data.text
        .split(/\n+/u)
        .filter((line) => line.trim())
        .map((line, index) => (
          <p key={index}>{line}</p>
        ))}
    </div>
  );
}

/** « Lire la transcription »: opens it in a window, beside « Écouter ». */
export function useTranscription() {
  const open = useFenetre();
  return (id: string, title: string) => open({ id: `transcription-${id}`, title: `Transcription · ${title}`, content: <TranscriptionAppel id={id} /> });
}
