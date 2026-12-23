import type { SpindleFrontendContext } from 'lumiverse-spindle-types';
import { requestHostUuid } from './uuid-client';

const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') { const node = document.createElement(tag); node.textContent = text; node.className = className; return node; }

/** The host's durable deletion of one saved record. Running it again after an unconfirmed result checks the same operation. */
export function createCharacterDeletion(ctx: SpindleFrontendContext, character: { id: string; name: string }, signal: AbortSignal) {
  let operationId: string | undefined;
  function check(value: unknown): boolean {
    if (signal.aborted) return false;
    const operation = record(value);
    if (operation.operationId !== operationId || operation.entityId !== character.id || operation.entity !== 'character') return false;
    if (operation.status === 'completed') return true;
    // The host reports a failed operation as final, so a new deletion attempt is safe.
    if (operation.status === 'failed') { operationId = undefined; throw new Error('Deletion failed. Your library may need refreshing before trying again.'); }
    return false;
  }
  async function send(): Promise<boolean> {
    const response = await fetch(`/api/v1/characters/${encodeURIComponent(character.id)}?operation_id=${encodeURIComponent(operationId!)}`, { method: 'DELETE', credentials: 'same-origin', signal });
    if (signal.aborted) return false;
    if (response.status >= 400 && response.status < 500) { operationId = undefined; throw new Error('The card could not be deleted. Refresh your library and try again.'); }
    if (!response.ok) throw new Error('Unconfirmed deletion');
    return check(await response.json());
  }
  /** True once the host confirms; false when it is still unconfirmed or was cancelled. */
  async function run(): Promise<boolean> {
    if (!operationId) {
      let granted = await ctx.permissions.getGranted(); if (signal.aborted) return false;
      if (!granted.includes('characters')) {
        await ctx.permissions.request(['characters'], { reason: 'Delete the saved character copy you confirmed.' }); if (signal.aborted) return false;
        granted = await ctx.permissions.getGranted(); if (signal.aborted) return false;
        if (!granted.includes('characters')) throw new Error('Enable Janiverse’s Characters permission in Extensions to delete cards.');
      }
      const value = record(await ctx.characters.get(character.id));
      if (signal.aborted) return false;
      if (value.id !== character.id || value.name !== character.name) throw new Error('This card changed. Reopen its profile before deleting it.');
      operationId = await requestHostUuid(ctx, signal);
      if (signal.aborted) return false;
      try { if (await send()) return true; }
      catch (error) { if (signal.aborted) return false; if (!operationId) throw error; /* Lost response: query the same operation. */ }
    }
    let resent = false;
    for (let attempt = 0; attempt < 30 && !signal.aborted; attempt++) {
      try {
        const response = await fetch(`/api/v1/characters/deletions/${encodeURIComponent(operationId!)}`, { credentials: 'same-origin', signal });
        if (signal.aborted) return false;
        if (response.ok && check(await response.json())) return true;
        // The host never received the request. Repeating it with the same operation ID cannot delete twice.
        if (response.status === 404 && !resent) { resent = true; if (await send()) return true; }
        if ([401, 403].includes(response.status)) throw new Error('You do not have permission to delete this card.');
      } catch (error) { if (signal.aborted) return false; if (error instanceof Error && /Deletion failed|permission|could not be deleted/.test(error.message)) throw error; }
      await new Promise<void>(resolve => { const timer = setTimeout(done, 1000); function done() { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); } signal.addEventListener('abort', done, { once: true }); });
    }
    return false;
  }
  return { run, get pending() { return !!operationId; } };
}

/** One selected saved record, confirmed by the host's durable deletion operation. */
export function mountCharacterDelete(ctx: SpindleFrontendContext, root: HTMLElement, character: { id: string; name: string }, onDeleted: () => void, buttonHost: HTMLElement = root) {
  let disposed = false, busy = false;
  const controller = new AbortController(), deletion = createCharacterDeletion(ctx, character, controller.signal);
  const open = el('button', 'Delete card', 'jb-button jb-delete-card'); open.type = 'button';
  const confirmation = el('section', '', 'jb-delete-confirmation'); confirmation.hidden = true; confirmation.setAttribute('aria-label', 'Confirm card deletion');
  const warning = el('p', `Delete “${character.name}”? This deletes this saved copy and its chats, and removes it from groups. Other saved copies stay in your library.`);
  const identity = el('small', `Selected copy: ${character.id}`), status = el('p', '', 'jb-status'); status.setAttribute('role', 'status');
  const remove = el('button', 'Delete this copy', 'jb-button jb-delete-card'), cancel = el('button', 'Cancel', 'jb-button'); remove.type = cancel.type = 'button';
  confirmation.append(warning, identity, remove, cancel, status); buttonHost.append(open); root.append(confirmation);
  const render = () => { remove.disabled = cancel.disabled = busy; remove.textContent = busy ? 'Deleting…' : deletion.pending ? 'Check deletion status' : 'Delete this copy'; };
  open.addEventListener('click', () => { if (disposed || busy) return; open.hidden = true; confirmation.hidden = false; cancel.focus(); });
  cancel.addEventListener('click', () => { if (disposed || busy) return; confirmation.hidden = true; open.hidden = false; open.focus(); });
  async function run() {
    if (disposed || busy) return;
    busy = true; status.textContent = 'Deleting this saved copy…'; render();
    try {
      const deleted = await deletion.run();
      if (disposed) return;
      if (deleted) onDeleted(); else status.textContent = 'Deletion is not confirmed yet. Check its status or refresh your library before trying again.';
    } catch (error) { if (!disposed) status.textContent = error instanceof Error ? error.message : 'Could not confirm deletion. Refresh your library.'; }
    finally { busy = false; if (!disposed) render(); }
  }
  remove.addEventListener('click', () => { void run(); });
  return () => { disposed = true; controller.abort(); open.remove(); confirmation.remove(); };
}
