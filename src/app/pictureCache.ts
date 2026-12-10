// Library pictures load asynchronously. A picture first asked for at the moment it has to
// appear is missing for a frame or two, which shows as a flash of whatever is behind it
// (a tank drawn as one picture per level blinked every time something arrived). So the
// pictures a board uses are loaded ahead of time and kept for the life of the app.
const cache = new Map<string, { dataUrl: string; img: HTMLImageElement }>();

export function pictureImage(id: string, dataUrl: string): HTMLImageElement {
  let known = cache.get(id);
  // The same id can be given new artwork (re-import), so the data decides.
  if (!known || known.dataUrl !== dataUrl) {
    const img = new Image();
    img.src = dataUrl;
    known = { dataUrl, img };
    cache.set(id, known);
  }
  return known.img;
}

/** Start loading every picture these annotations will ever show. */
export function warmPictures(
  annotations: readonly { kind?: string; customIconId?: string }[],
  find: (id: string) => { id: string; dataUrl: string } | undefined,
): void {
  for (const a of annotations) {
    if (a.kind !== 'custom' || !a.customIconId) continue;
    const entry = find(a.customIconId);
    if (entry) pictureImage(entry.id, entry.dataUrl);
  }
}
