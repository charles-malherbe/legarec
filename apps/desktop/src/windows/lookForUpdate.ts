/** « Rechercher une mise à jour », pressed in the window: heard by `UpdateWindow`, as the same entry of the menus is. */
const asks = new EventTarget();

export const lookForUpdate = () => void asks.dispatchEvent(new Event('ask'));
export function onLookForUpdate(listener: () => void): () => void {
  asks.addEventListener('ask', listener);
  return () => asks.removeEventListener('ask', listener);
}
