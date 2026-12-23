import { afterEach, beforeEach, expect, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { openCopyCleanup } from '../src/copy-cleanup';
import { withHostUuid } from './host-uuid-fixture';

const originals = { document: globalThis.document, fetch: globalThis.fetch };
const settle = async () => { for (let i = 0; i < 150; i++) await Promise.resolve(); };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const copies = ['first', 'second', 'third'].map(id => ({ id, name: 'Mira' }));
let dom: JSDOM, root: HTMLElement, ctx: any, chats: Record<string, any[]>, groups: Record<string, any[]>, deleted: string[], reported: string[], unreadable: string, favorite: string;
beforeEach(() => {
  dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/' }); globalThis.document = dom.window.document;
  deleted = []; reported = []; unreadable = ''; favorite = ''; groups = {};
  chats = { first: [], second: [{ id: 'a', name: 'Harbour' }, { id: 'b', name: 'Storm' }], third: [{ id: 'c', name: 'Lone chat' }] };
  globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost'), id = url.pathname.split('/').at(-1)!;
    if (init.method === 'DELETE') { deleted.push(id); return json({ operationId: url.searchParams.get('operation_id'), entity: 'character', entityId: id, status: 'completed' }); }
    if (url.pathname.includes('/chats/character-chats/')) return id === unreadable ? json({}, 500) : json(chats[id] ?? []);
    if (url.pathname.endsWith('/chats/group-chats')) return json(groups[url.searchParams.get('character_ids')!] ?? []);
    throw new Error(`Unexpected ${url}`);
  }) as typeof fetch;
  ctx = withHostUuid({
    permissions: { getGranted: async () => ['characters'], request: async () => ['characters'] }, characters: { get: async (id: string) => ({ id, name: 'Mira' }) },
    ui: { showModal() { root = document.createElement('section'); document.body.append(root); const off: Array<() => void> = []; return { root, onDismiss(fn: () => void) { off.push(fn); return () => {}; }, dismiss() { root.remove(); off.forEach(fn => fn()); } }; } },
  } as any);
});
afterEach(() => { dom.window.close(); Object.assign(globalThis, originals); });
async function open() { openCopyCleanup(ctx, { copies, isFavorite: id => id === favorite, onDeleted: id => { reported.push(id); } }); await settle(); }
const go = () => root.querySelector<HTMLButtonElement>('.jb-copy-delete')!;
const input = (label: string) => root.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
function set(label: string) { const node = input(label); node.checked = true; node.dispatchEvent(new dom.window.Event('change', { bubbles: true })); }
const warning = () => root.querySelector<HTMLElement>('.jb-copy-warning')!;

test('it suggests keeping the most used copy and ticks only copies without chats', async () => {
  await open(); expect(input('Keep copy 2').checked).toBe(true); expect(input('Delete copy 2').disabled).toBe(true);
  expect(input('Delete copy 1').checked).toBe(true); expect(input('Delete copy 3').checked).toBe(false);
  go().click(); expect(deleted).toEqual([]); expect(warning().textContent).toContain('They have no chats of their own');
  go().click(); await settle(); expect(deleted).toEqual(['first']); expect(reported).toEqual(['first']); expect(root.textContent).toContain('Deleted 1 copy.');
});

test('a favorite without chats is never ticked for you', async () => { favorite = 'first'; await open(); expect(input('Delete copy 1').checked).toBe(false); expect(go().disabled).toBe(true); });

test('every chat that would be lost is named before anything is deleted, and Go back cancels', async () => {
  groups = { third: [{ id: 'g', name: 'Crew' }] }; await open(); set('Delete copy 3'); go().click();
  expect([...warning().querySelectorAll('li')].map(node => node.textContent)).toEqual(['Lone chat']);
  expect(warning().textContent).toContain('2 copies of “Mira” and 1 chat with all messages'); expect(warning().textContent).toContain('leave 1 group chat');
  root.querySelector<HTMLButtonElement>('.jb-settings-cancel')!.click(); await settle(); expect(warning().hidden).toBe(true); expect(deleted).toEqual([]);
});

test('a chat that appears after the list was shown stops that deletion', async () => {
  await open(); go().click(); chats.first = [{ id: 'new', name: 'Just started' }]; go().click(); await settle();
  expect(deleted).toEqual([]); expect(root.textContent).toContain('Its chats changed while this window was open'); expect(root.textContent).toContain('Just started'); expect(input('Delete copy 1').checked).toBe(false);
});

test('a copy whose chats cannot be read cannot be deleted', async () => { unreadable = 'first'; await open(); expect(input('Delete copy 1').disabled).toBe(true); expect(go().disabled).toBe(true); expect(root.textContent).toContain('could not be read'); });
