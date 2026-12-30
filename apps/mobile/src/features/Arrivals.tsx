import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';
import { AppState, Linking } from 'react-native';
import { ask, takeAsked } from '../lib/asked';
import { takeHanded } from '../lib/files';
import { pile } from '../lib/handed';
import { listen, renew } from '../lib/push';
import { useUser } from '../lib/session';
import { useToast } from '../ui/feedback';

/**
 * What came from outside, once the session is open: the page asked while the application was locked, then the files that
 * another application hands over, which wait for the choice of a case, and the notifications of the phone. Nothing is sent from
 * here.
 */
export function Arrivals() {
  const toast = useToast();
  const client = useQueryClient();
  const { userId } = useUser();
  const look = useEffectEvent(async () => {
    try {
      const handed = await takeHanded();
      if (!handed) return;
      if (handed.refused) toast({ tone: 'danger', message: 'Legarec accepte les PDF et les images de 10 Mo au plus, 10 fichiers à la fois.' });
      if (!handed.files.length) return;
      pile.add(handed.files);
      router.navigate('/documents/ajouter');
    } catch {
      toast({ tone: 'danger', message: 'Le fichier partagé n’a pas pu être lu. Partagez-le à nouveau.' });
    }
  });
  useEffect(() => {
    const route = takeAsked();
    if (route) router.navigate(route);
    void look();
    const front = AppState.addEventListener('change', (state) => {
      if (state === 'active') void look();
    });
    // With two applications side by side, this one is never put aside.
    const link = Linking.addEventListener('url', () => void look());
    return () => {
      front.remove();
      link.remove();
    };
  }, []);
  useEffect(() => {
    void renew(userId);
    return listen({
      opened: () => {
        // The session may have been locked meanwhile: the page then waits for it to open.
        ask('/notifications');
        router.navigate('/notifications');
      },
      received: () => ['/shell', '/notifications'].forEach((path) => void client.invalidateQueries({ queryKey: [path] })),
      moved: () => void renew(userId),
    });
  }, [client, userId]);
  return null;
}
