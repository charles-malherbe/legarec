import { download, openSound, type Sound } from '@legarec/platform';
import { useEffect, useRef, useState } from 'react';

/**
 * The recording of a call, read from the API (`GET /calls/recordings/:id`, Director and manager, each listening audited)
 * and played in memory, one at a time (question 245): Équipe › Appels passés and the case (question 385). Read once: a
 * pause, a move or a change of speed asks the API for nothing, so one listening is one line of the audit (22/12/2026).
 */
export function useRecording() {
  const [current, setCurrent] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [rate, setRate] = useState(1);
  const [unheard, setUnheard] = useState<string | null>(null);
  const sound = useRef<Sound | null>(null);
  // The last one asked: a recording that arrives after another was chosen, or after the page was left, is dropped.
  const asked = useRef<string | null>(null);
  const close = () => {
    asked.current = null;
    sound.current?.close();
    sound.current = null;
    setCurrent(null);
    setPlaying(false);
    setPosition(0);
    setSeconds(0);
  };
  useEffect(
    () => () => {
      asked.current = null;
      sound.current?.close();
    },
    [],
  );
  const fail = (id: string) => {
    close();
    setUnheard(id);
  };
  const listen = async (id: string) => {
    if (current === id) {
      // Still on its way from the API: the same button gives it up.
      if (!sound.current) return close();
      if (playing) return sound.current.pause();
      try {
        await sound.current.play();
      } catch {
        fail(id);
      }
      return;
    }
    close();
    setUnheard(null);
    asked.current = id;
    setCurrent(id);
    setPlaying(true);
    try {
      const { blob } = await download(`/calls/recordings/${encodeURIComponent(id)}`);
      if (asked.current !== id) return;
      sound.current = openSound(blob, { onPlaying: setPlaying, onTime: setPosition, onLength: setSeconds });
      sound.current.setRate(rate);
      await sound.current.play();
    } catch {
      if (asked.current === id) fail(id);
    }
  };
  return {
    /** The call in the player, playing or paused. */
    current,
    playing: playing ? current : null,
    unheard,
    listen,
    close,
    player: {
      playing,
      position,
      seconds,
      rate,
      onToggle: () => void (current && listen(current)),
      onSeek: (to: number) => {
        sound.current?.seek(to);
        setPosition(to);
      },
      onRate: (next: number) => {
        sound.current?.setRate(next);
        setRate(next);
      },
      onClose: close,
    },
  };
}
