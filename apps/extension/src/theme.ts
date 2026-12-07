/**
 * Follows the OS colour scheme by toggling the `dark` class the shared UI
 * stylesheet expects. Returns a cleanup for the media-query listener.
 */
export function applyPreferredColorScheme(target: HTMLElement): () => void {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const update = (): void => {
    target.classList.toggle('dark', media.matches);
  };

  update();
  media.addEventListener('change', update);
  return () => {
    media.removeEventListener('change', update);
  };
}
