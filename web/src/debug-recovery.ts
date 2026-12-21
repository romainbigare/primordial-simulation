// Only the short rendering history of a Debug recording survives an interrupted page.
import { DebugJournal } from './debug-journal';
import { saveFile } from './save-file';

/** Offer the interrupted recording before a new world has to load. A reload does not tell us why the page ended. */
export function offerRecovery(journal: DebugJournal): void {
  const previous = journal.previous();
  if (!previous) return;
  const box = document.createElement('aside');
  box.className = 'recovery glass';
  box.setAttribute('aria-label', 'Interrupted debug recording');
  const save = document.createElement('button'), discard = document.createElement('button');
  save.textContent = 'Save report';
  discard.textContent = 'Dismiss';
  save.onclick = () => saveFile('ew-interrupted.json', new Blob([JSON.stringify(previous)], { type: 'application/json' }));
  discard.onclick = () => { journal.clearPrevious(); box.remove(); };
  box.append('Debug recording interrupted. Save the last rendering samples before dismissing.', save, discard);
  document.body.append(box);
}
