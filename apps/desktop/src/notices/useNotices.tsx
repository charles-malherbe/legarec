import { useCards } from '@legarec/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { onNative, type Notice } from '../native/bridge';
import { NoticeCard } from './NoticeCard';

/** In the main window: the cards the native side asks for, those it takes back, and the bell once some were read. */
export function useNotices(): void {
  const cards = useCards();
  const client = useQueryClient();
  useEffect(() => {
    const stops = [
      onNative<Notice>('notice', (notice) => cards.show(notice.id, (close) => <NoticeCard notice={notice} onClose={close} />)),
      onNative<string>('notice-gone', cards.close),
      onNative('notices-read', () => {
        for (const key of ['shell', '/notifications']) void client.invalidateQueries({ queryKey: [key] });
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [cards, client]);
}
