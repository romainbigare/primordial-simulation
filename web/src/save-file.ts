// Hand the viewer a file the page made: through the `downloads` capability where the page runs as a claude.ai
// artifact (whose frame may not download by itself: the viewer confirms the save), else as a plain download.

/** The `downloads` capability's namespace (`save`), as an artifact's runtime gives it. */
interface Downloads { save(r: { filename: string; data: Blob }): Promise<unknown> }
/** The artifact's runtime, where the page runs as one. */
type Runtime = { use(name: string): Promise<Downloads | null> };

/** Save `data` as the file `filename`. A save the viewer declines ends quietly; one that fails throws (the page's
 * error box says it). */
export async function saveFile(filename: string, data: Blob): Promise<void> {
  const runtime = (window as Window & { claude?: Runtime }).claude;
  const downloads = runtime ? await runtime.use('downloads') : null;
  if (downloads) {
    try { await downloads.save({ filename, data }); } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== 'declined') throw new Error(`The file ${filename} was not saved (${code ?? String(e)}).`);
    }
    return;
  }
  const a = document.createElement('a'), url = URL.createObjectURL(data);
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), SAVE_URL_MS);
}

/** A plain download's object URL is kept this long for the browser to read it, ms. */
const SAVE_URL_MS = 60000;
