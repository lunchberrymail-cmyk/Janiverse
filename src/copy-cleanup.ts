import type { SpindleFrontendContext, SpindleModalHandle } from 'lumiverse-spindle-types';
import { manageDialog } from './dialog';
import { createCharacterDeletion } from './character-delete';
import type { CharacterSummary } from './character-library';

type Chat = { id: string; name: string };
type Copy = { card: CharacterSummary; chats?: Chat[]; groups?: Chat[]; deletion?: ReturnType<typeof createCharacterDeletion>; gone?: boolean; note: string; remove: boolean };
type Options = { copies: readonly CharacterSummary[]; isFavorite(id: string): boolean; onDeleted(id: string): void };
const text = (value: unknown) => typeof value === 'string' ? value : '';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', value = '') { const node = document.createElement(tag); node.className = cls; node.textContent = value; return node; }
function plural(count: number, one: string, many = `${one}s`) { return `${count} ${count === 1 ? one : many}`; }
function savedDate(value: unknown) { const date = typeof value === 'number' ? new Date(value * 1000) : undefined; return date && Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''; }

/** Keep one saved copy of a card and delete chosen others. Every chat that would go is listed first. */
export function openCopyCleanup(ctx: SpindleFrontendContext, options: Options): SpindleModalHandle {
  const name = options.copies[0]?.name ?? 'Character';
  const modal = ctx.ui.showModal({ title: `Clean up copies of ${name}`, width: 720, maxHeight: 860, persistent: true });
  const root = modal.root, abort = new AbortController(); let busy = false, confirming = false, closed = false;
  root.classList.add('jb-settings', 'jb-copy-cleanup');
  modal.onDismiss(() => { closed = true; abort.abort(); });
  manageDialog(modal, `Clean up copies of ${name}`, () => !busy);
  const copies: Copy[] = options.copies.map(card => ({ card, note: 'Checking its chats…', remove: false }));
  let keep = copies[0]?.card.id ?? '';
  const list = el('div', 'jb-copy-list'), status = el('p', 'jb-settings-status'); status.setAttribute('role', 'status');
  const warning = el('section', 'jb-copy-warning'); warning.hidden = true; warning.setAttribute('aria-label', 'Confirm deletion');
  const actions = el('div', 'jb-settings-actions');
  const cancel = el('button', 'jb-settings-cancel', 'Close'); cancel.type = 'button';
  const go = el('button', 'jb-settings-save jb-copy-delete', 'Delete copies'); go.type = 'button';
  actions.append(cancel, go);
  root.append(el('p', 'jb-settings-intro', 'These cards are identical. Choose the one to keep, then tick the copies to delete. A deleted copy takes its chats with it, because Lumiverse cannot move chats between cards.'), list, warning, status, actions);

  async function read(path: string): Promise<Array<Chat>> {
    const response = await fetch(`/api/v1${path}`, { credentials: 'same-origin', signal: abort.signal });
    if (!response.ok) throw new Error('read');
    const value: unknown = await response.json(); if (!Array.isArray(value)) throw new Error('read');
    return value.filter(row => row && typeof row === 'object' && text(row.id)).map(row => ({ id: row.id, name: text(row.name) || 'Untitled chat' }));
  }
  async function readChats(copy: Copy) {
    const id = encodeURIComponent(copy.card.id);
    const [all, groups] = await Promise.all([read(`/chats/character-chats/${id}`), read(`/chats/group-chats?character_ids=${id}`)]);
    const groupIds = new Set(groups.map(chat => chat.id));
    return { chats: all.filter(chat => !groupIds.has(chat.id)), groups };
  }
  const fingerprint = (value: { chats?: Chat[]; groups?: Chat[] }) => JSON.stringify([value.chats, value.groups].map(rows => rows?.map(row => row.id).sort()));
  const chosen = () => copies.filter(copy => copy.remove && !copy.gone && copy.card.id !== keep);

  function render() {
    if (closed) return;
    list.replaceChildren(...copies.filter(copy => !copy.gone).map(copy => {
      const { card } = copy, index = options.copies.findIndex(item => item.id === card.id) + 1, kept = card.id === keep, known = !!copy.chats;
      const row = el('article', `jb-copy-row${kept ? ' jb-copy-kept' : ''}`); row.dataset.copyId = card.id;
      const portrait = el('span', 'jb-copy-portrait', card.name.slice(0, 1).toUpperCase());
      if (card.image_id) { const image = el('img'); image.src = `/api/v1/images/${encodeURIComponent(card.image_id)}?size=sm`; image.alt = ''; image.addEventListener('error', () => image.remove()); portrait.append(image); }
      const info = el('div', 'jb-copy-info'); const when = savedDate(card.created_at);
      info.append(el('strong', '', `Copy ${index}${options.isFavorite(card.id) ? ' ♥' : ''}`), el('small', '', when ? `Added ${when}` : ''));
      if (known) {
        const chats = copy.chats!, groups = copy.groups!;
        info.append(el('p', '', [chats.length ? plural(chats.length, 'chat') : 'No chats', groups.length ? `in ${plural(groups.length, 'group chat')}` : ''].filter(Boolean).join(', ')));
        if (chats.length || groups.length) {
          const names = el('details'), items = el('ul'); names.append(el('summary', '', 'Show chat names'), items);
          for (const chat of chats) items.append(el('li', '', chat.name)); for (const chat of groups) items.append(el('li', '', `${chat.name} (group)`)); info.append(names);
        }
      }
      if (copy.note) info.append(el('p', 'jb-copy-note', copy.note));
      const choices = el('div', 'jb-copy-choices');
      const keepLabel = el('label'), keepInput = el('input'); keepInput.type = 'radio'; keepInput.name = 'jb-copy-keep'; keepInput.checked = kept; keepInput.disabled = busy || confirming; keepInput.setAttribute('aria-label', `Keep copy ${index}`);
      keepInput.addEventListener('change', () => { keep = card.id; copy.remove = false; render(); list.querySelector<HTMLInputElement>('input[type=radio]:checked')?.focus({ preventScroll: true }); }); keepLabel.append(keepInput, 'Keep');
      const removeLabel = el('label'), removeInput = el('input'); removeInput.type = 'checkbox'; removeInput.checked = copy.remove && !kept; removeInput.disabled = busy || confirming || kept || !known; removeInput.setAttribute('aria-label', `Delete copy ${index}`);
      removeInput.addEventListener('change', () => { copy.remove = removeInput.checked; sync(); }); removeLabel.append(removeInput, 'Delete');
      choices.append(keepLabel, removeLabel); row.append(portrait, info, choices); return row;
    }));
    sync();
  }
  function sync() {
    const count = chosen().length;
    go.disabled = busy || !count; cancel.disabled = busy; root.setAttribute('aria-busy', String(busy));
    go.textContent = busy ? 'Deleting…' : confirming ? `Yes, delete ${plural(count, 'copy', 'copies')}` : `Delete ${plural(count, 'copy', 'copies')}`;
    cancel.textContent = confirming ? 'Go back' : 'Close';
  }
  function confirm() {
    const rows = chosen(), chats = rows.reduce((sum, copy) => sum + copy.chats!.length, 0), groups = new Set(rows.flatMap(copy => copy.groups!.map(chat => chat.id))).size;
    warning.replaceChildren(el('p', '', `This permanently deletes ${plural(rows.length, 'copy', 'copies')} of “${name}”${chats ? ` and ${plural(chats, 'chat')} with all messages` : '. They have no chats of their own'}.${groups ? ` The copies also leave ${plural(groups, 'group chat')}.` : ''}`));
    const names = rows.flatMap(copy => copy.chats!.map(chat => chat.name));
    if (names.length) { const items = el('ul'); items.append(...names.map(item => el('li', '', item))); warning.append(el('p', '', 'Chats that will be deleted:'), items); }
    confirming = true; warning.hidden = false; status.textContent = ''; render(); cancel.focus();
  }
  function back() { confirming = false; warning.hidden = true; render(); }
  async function run() {
    busy = true; status.textContent = ''; status.dataset.tone = ''; render(); let failed = 0, done = 0;
    for (const copy of chosen()) {
      copy.note = 'Deleting…'; render();
      try {
        if (!copy.deletion?.pending) {
          // Stop if a chat appeared since the list was shown: the person has not agreed to lose it.
          const fresh = await readChats(copy); if (closed) return;
          if (fingerprint(fresh) !== fingerprint(copy)) { Object.assign(copy, fresh, { remove: false }); throw new Error('Its chats changed while this window was open. Check them, then choose it again.'); }
        }
        copy.deletion ??= createCharacterDeletion(ctx, copy.card, abort.signal);
        const removed = await copy.deletion.run();
        if (removed) { copy.gone = true; done++; options.onDeleted(copy.card.id); }
        if (closed) return;
        if (!removed) { failed++; copy.note = 'Not confirmed yet. Choose Delete again to check.'; }
      } catch (error) { if (closed) return; failed++; copy.note = error instanceof Error && error.message && error.message !== 'read' ? error.message : 'Could not delete this copy. It is still in your library.'; }
      render();
    }
    busy = false; back();
    status.dataset.tone = failed ? 'warning' : 'success';
    status.textContent = `${done ? `Deleted ${plural(done, 'copy', 'copies')}.` : ''}${failed ? ` ${plural(failed, 'copy', 'copies')} could not be deleted. See the notes above.` : ''}`.trim();
    cancel.focus();
  }
  cancel.addEventListener('click', () => { if (busy) return; if (confirming) back(); else modal.dismiss(); });
  go.addEventListener('click', () => { if (busy || !chosen().length) return; if (confirming) void run(); else confirm(); });
  render();
  void Promise.all(copies.map(async copy => {
    try { Object.assign(copy, await readChats(copy)); copy.note = ''; } catch { copy.note = 'Its chats could not be read, so it cannot be deleted here.'; }
  })).then(() => {
    if (closed) return;
    // Suggest the copy that is used most, and tick only copies nobody would miss.
    const weight = (copy: Copy) => (copy.chats ? copy.chats.length + copy.groups!.length : 1e9) + (options.isFavorite(copy.card.id) ? .5 : 0);
    keep = [...copies].sort((a, b) => weight(b) - weight(a))[0]?.card.id ?? '';
    for (const copy of copies) copy.remove = copy.card.id !== keep && weight(copy) === 0;
    render();
  });
  return modal;
}
