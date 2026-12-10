import { download, playSound } from '@legarec/platform';
import { useEffect, useRef, useState } from 'react';

/**
 * The recording of a call, read from the API (`GET /calls/recordings/:id`, Director and manager, each listening audited)
 * and played in memory, one at a time (question 245): Équipe › Appels passés and the case (question 385).
 */
export function useRecording() {
  const [playing, setPlaying] = useState<string | null>(null);
  const [unheard, setUnheard] = useState<string | null>(null);
  const stopSound = useRef<(() => void) | null>(null);
  useEffect(() => () => stopSound.current?.(), []);
  const listen = async (id: string) => {
    stopSound.current?.();
    stopSound.current = null;
    setUnheard(null);
    if (playing === id) {
      setPlaying(null);
      return;
    }
    setPlaying(id);
    try {
      const { blob } = await download(`/calls/recordings/${encodeURIComponent(id)}`);
      stopSound.current = await playSound(blob, () => setPlaying((current) => (current === id ? null : current)));
    } catch {
      setPlaying((current) => (current === id ? null : current));
      setUnheard(id);
    }
  };
  return { playing, unheard, listen };
}
