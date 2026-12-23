import type { SpindleFrontendContext } from 'lumiverse-spindle-types';

const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && !!item) : [];

/** A short list of strings saved to the person's account through the host's extension settings. */
export function createPreferenceList(ctx: SpindleFrontendContext, key: string, limit = 200) {
  let items: string[] = [], queue: Promise<unknown> = Promise.resolve(), disposed = false, loaded = !ctx.settings?.get;
  async function read() { const saved = await ctx.settings!.get<unknown>(key); if (!disposed) items = strings(saved); }
  // A slow or missing settings service must never hold up the page that uses this list.
  const first = ctx.settings?.get ? read().catch(() => { /* Start empty; saving reads again. */ }) : Promise.resolve();
  const ready = Promise.race([first, new Promise<void>(resolve => { setTimeout(resolve, 1500); })]).then(() => { loaded = true; });
  /** Re-read before writing, so another tab's change is merged instead of replaced. */
  function change(update: (current: string[]) => string[]): Promise<void> {
    const next = queue.then(async () => {
      if (disposed || !ctx.settings?.get || !ctx.settings.set) throw new Error('Preferences unavailable');
      await read(); const changed = update([...items]);
      if (changed.length > limit) throw new Error('limit');
      await ctx.settings.set(key, changed); items = changed;
    });
    queue = next.catch(() => {});
    return next;
  }
  return {
    ready,
    get loaded() { return loaded; },
    get items(): readonly string[] { return items; },
    has: (item: string) => items.includes(item),
    add: (item: string) => change(current => [...current.filter(other => other !== item), item]),
    remove: (item: string) => change(current => current.filter(other => other !== item)),
    destroy() { disposed = true; },
  };
}
