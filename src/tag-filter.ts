import type { SpindleFrontendContext } from 'lumiverse-spindle-types';
import { createPreferenceList } from './preference-list';

type Tagged = { tags?: string[] };
const SHOWN = 40;
const keyOf = (tag: string) => tag.trim().replace(/\s+/g, ' ').toLowerCase();
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') { const node = document.createElement(tag); node.className = cls; node.textContent = text; return node; }
function button(text: string, action: () => void, cls: string) { const node = el('button', cls, text); node.type = 'button'; node.addEventListener('click', action); return node; }

/** Narrow the gallery to tags, or keep cards with a tag out of sight. Cards themselves are never edited. */
export function createTagFilter(ctx: SpindleFrontendContext, changed: () => void) {
  const hidden = createPreferenceList(ctx, 'home:hidden_tags');
  const chosen = new Map<string, string>(); let known = new Map<string, { label: string; count: number }>();
  const root = el('section', 'jb-tag-filter'); root.setAttribute('aria-label', 'Filter by tags');
  const toggle = button('Tags', () => { panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden)); if (!panel.hidden) { render(); search.focus({ preventScroll: true }); } }, 'jb-filter jb-tag-toggle');
  toggle.setAttribute('aria-expanded', 'false');
  const active = el('div', 'jb-tag-active');
  const panel = el('div', 'jb-tag-panel'); panel.hidden = true;
  const search = el('input', 'jb-tag-search'); search.type = 'search'; search.maxLength = 100; search.placeholder = 'Find a tag…'; search.setAttribute('aria-label', 'Find a tag');
  const list = el('div', 'jb-tag-list'), more = el('p', 'jb-tag-note'), hiddenRow = el('div', 'jb-tag-hidden');
  const status = el('p', 'jb-status'); status.setAttribute('role', 'status');
  panel.append(el('p', 'jb-tag-note', 'Tap a tag to see only cards that have it. Choose two or more to narrow further. The × beside a tag hides its cards from Home.'), search, list, more, hiddenRow, status);
  root.append(active, panel);
  function choose(tag: string) {
    const key = keyOf(tag); if (!key) return;
    if (chosen.has(key)) chosen.delete(key); else chosen.set(key, known.get(key)?.label ?? tag.trim());
    render(); changed();
  }
  async function hide(tag: string, on: boolean) {
    const key = keyOf(tag); status.textContent = '';
    try { await (on ? hidden.add(key) : hidden.remove(key)); if (on) chosen.delete(key); }
    catch { status.textContent = 'Could not save your hidden tags. Please try again.'; return; }
    render(); changed(); search.focus({ preventScroll: true });
  }
  function render() {
    active.replaceChildren(...[...chosen].map(([, label]) => { const node = button(`${label} ×`, () => choose(label), 'jb-tag-chip'); node.setAttribute('aria-label', `Stop filtering by ${label}`); return node; }));
    if (chosen.size > 1) active.append(button('Clear tags', () => { chosen.clear(); render(); changed(); }, 'jb-text-button'));
    active.hidden = !chosen.size; toggle.classList.toggle('jb-selected', !!chosen.size);
    if (panel.hidden) return;
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.jb-tag-option')?.dataset.tag;
    const query = keyOf(search.value);
    const matches = [...known].filter(([key]) => !hidden.has(key) && key.includes(query)).sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label));
    list.replaceChildren(...matches.slice(0, SHOWN).map(([key, { label, count }]) => {
      const option = el('span', 'jb-tag-option'); option.dataset.tag = key;
      const pick = button(label, () => choose(label), 'jb-tag-pick'); pick.append(el('small', '', String(count))); pick.setAttribute('aria-pressed', String(chosen.has(key))); pick.setAttribute('aria-label', `${label}, ${count} ${count === 1 ? 'card' : 'cards'}`);
      const remove = button('×', () => { void hide(label, true); }, 'jb-tag-hide'); remove.title = `Hide cards tagged ${label}`; remove.setAttribute('aria-label', remove.title);
      option.append(pick, remove); return option;
    }));
    if (focused) [...list.children].find(node => (node as HTMLElement).dataset.tag === focused)?.querySelector('button')?.focus({ preventScroll: true });
    more.textContent = !known.size ? 'Your cards have no tags yet.' : !matches.length ? 'No tag matches.' : matches.length > SHOWN ? `Showing ${SHOWN} of ${matches.length} tags. Type to find others.` : '';
    more.hidden = !more.textContent;
    hiddenRow.replaceChildren(...(hidden.items.length ? [el('span', 'jb-tag-note', 'Hidden:'), ...hidden.items.map(key => { const label = known.get(key)?.label ?? key; const node = button(`${label} ↺`, () => { void hide(key, false); }, 'jb-tag-chip'); node.setAttribute('aria-label', `Show cards tagged ${label} again`); return node; })] : []));
  }
  search.addEventListener('input', render); render();
  const keys = (card: Tagged) => new Set((card.tags ?? []).map(keyOf));
  return {
    root, toggle, ready: hidden.ready, choose,
    get loaded() { return hidden.loaded; },
    get key() { return JSON.stringify([[...chosen.keys()].sort(), [...hidden.items].sort()]); },
    get active() { return chosen.size > 0; },
    /** Remember which tags exist, using the spelling most cards use first. */
    learn(cards: readonly Tagged[]) {
      known = new Map();
      for (const card of cards) { const seen = new Set<string>(); for (const tag of card.tags ?? []) { const key = keyOf(tag); if (!key || seen.has(key)) continue; seen.add(key); const entry = known.get(key); if (entry) entry.count++; else known.set(key, { label: tag.trim(), count: 1 }); } }
      render();
    },
    /** Hidden tags apply everywhere on Home, including Favorites. */
    isHidden: (card: Tagged) => hidden.items.length > 0 && [...keys(card)].some(key => hidden.has(key)),
    matches(card: Tagged) { if (!chosen.size) return true; const own = keys(card); return [...chosen.keys()].every(key => own.has(key)); },
    destroy() { hidden.destroy(); },
  };
}
