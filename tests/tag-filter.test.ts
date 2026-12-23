import { afterEach, beforeEach, expect, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { createTagFilter } from '../src/tag-filter';
import { createPreferenceList } from '../src/preference-list';

const original = globalThis.document;
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
let dom: JSDOM, saved: Record<string, unknown>, ctx: any, changes: number, fail: boolean;
beforeEach(() => {
  dom = new JSDOM('<!doctype html><body></body>'); globalThis.document = dom.window.document; saved = {}; changes = 0; fail = false;
  ctx = { settings: { get: async (key: string) => structuredClone(saved[key]), set: async (key: string, value: unknown) => { if (fail) throw new Error('offline'); saved[key] = structuredClone(value); } } };
});
afterEach(() => { dom.window.close(); globalThis.document = original; });
const cards = [{ tags: ['Fantasy', 'Elf'] }, { tags: ['fantasy'] }, { tags: ['Horror'] }, {}];
function mount() { const filter = createTagFilter(ctx, () => { changes++; }); document.body.append(filter.toggle, filter.root); filter.learn(cards); return filter; }
const labelled = (label: string) => document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

test('choosing tags narrows to cards that have all of them, ignoring case', async () => {
  const filter = mount(); await filter.ready; filter.toggle.click();
  labelled('Fantasy, 2 cards').click(); expect(cards.filter(filter.matches)).toEqual([cards[0], cards[1]]);
  labelled('Elf, 1 card').click(); expect(cards.filter(filter.matches)).toEqual([cards[0]]);
  expect(filter.active).toBe(true); expect(changes).toBe(2);
  labelled('Stop filtering by Elf').click(); expect(cards.filter(filter.matches)).toHaveLength(2);
  expect(saved).toEqual({}); filter.destroy();
});

test('a hidden tag is remembered, hides its cards and can be shown again', async () => {
  const filter = mount(); await filter.ready; filter.toggle.click(); labelled('Hide cards tagged Horror').click(); await settle();
  expect(saved).toEqual({ 'home:hidden_tags': ['horror'] }); expect(cards.filter(filter.isHidden)).toEqual([cards[2]]); filter.destroy();
  document.body.replaceChildren(); const next = mount(); await next.ready; expect(cards.filter(next.isHidden)).toEqual([cards[2]]);
  next.toggle.click(); labelled('Show cards tagged Horror again').click(); await settle();
  expect(saved['home:hidden_tags']).toEqual([]); expect(cards.some(next.isHidden)).toBe(false); next.destroy();
});

test('a failed save says so and does not pretend the tag is hidden', async () => {
  const filter = mount(); await filter.ready; filter.toggle.click(); fail = true; labelled('Hide cards tagged Horror').click(); await settle();
  expect(cards.some(filter.isHidden)).toBe(false); expect(filter.root.textContent).toContain('Could not save your hidden tags'); filter.destroy();
});

test('saved lists merge changes from another tab and refuse to grow past their limit', async () => {
  const list = createPreferenceList(ctx, 'my_chats:pinned', 2); await list.ready;
  saved['my_chats:pinned'] = ['elsewhere']; await Promise.all([list.add('one'), list.add('one')]); expect(list.items).toEqual(['elsewhere', 'one']);
  await expect(list.add('two')).rejects.toThrow('limit'); expect(saved['my_chats:pinned']).toEqual(['elsewhere', 'one']);
  await list.remove('elsewhere'); expect(saved['my_chats:pinned']).toEqual(['one']); list.destroy();
});
