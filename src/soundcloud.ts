import type { SpindleFrontendContext } from 'lumiverse-spindle-types';

const PLAYER_ORIGIN = 'https://w.soundcloud.com';
const API_SCRIPT = `${PLAYER_ORIGIN}/player/api.js`;
const WINDOW_TITLE = 'This Lumiverse doesn’t allow players inside the chat, so Play opens SoundCloud’s own player in a small window.';
const WINDOW_NAME = 'janiverse-soundcloud';
const WINDOW_FEATURES = 'popup=yes,width=460,height=220';
const TRACK_ID = /^[1-9]\d{0,19}$/;
const SLUG = /^[a-z\d_-]+$/i;
const NON_TRACK_NAMES = new Set(['sets', 'tracks', 'albums', 'reposts', 'likes', 'popular-tracks', 'followers', 'following', 'comments']);
const NON_USERS = new Set(['discover', 'you', 'stream', 'charts', 'search', 'upload', 'pages', 'settings', 'messages', 'people', 'terms-of-use', 'mobile', 'tracks', 'playlists', 'sets', 'users', 'stations', 'tags', 'genres', 'subscriptions', 'pro', 'login', 'logout', 'connect', 'jobs', 'advertising', 'artists', 'cookies', 'imprint', 'copyright']);

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag); node.className = cls; node.textContent = text; return node;
}

/** A public track only. Never forwards card-supplied query strings, credentials or HTML. */
export function soundCloudTrackUrl(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) return null;
    value = String(value);
  }
  if (typeof value !== 'string' || value.length > 2048) return null;
  const input = value.trim();
  if (TRACK_ID.test(input)) return `https://api.soundcloud.com/tracks/${input}`;
  // Encoded path separators/credentials and private tokens are deliberately unsupported.
  if (!/^https:\/\//i.test(input) || /[\\\u0000-\u0020\u007f]/.test(input)) return null;
  try {
    const url = new URL(input);
    // Share → Embed can name a track as "soundcloud:tracks:123" (percent-encoded) instead of 123.
    const rawPath = input.replace(/^https:\/\/[^/?#]+/i, '').split(/[?#]/, 1)[0].replace(/^\/tracks\/soundcloud(?:%3A|:)tracks(?:%3A|:)(?=\d+\/?$)/i, '/tracks/');
    // The query is dropped, so only the address itself has to be free of encoded characters.
    if (/%/.test(input.split(/[/?#]/, 3)[2] ?? '') || /%/.test(rawPath)) return null;
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.searchParams.has('secret_token')) return null;
    if (url.hostname === 'api.soundcloud.com') {
      const match = /^\/tracks\/([1-9]\d{0,19})\/?$/.exec(rawPath);
      return match ? `https://api.soundcloud.com/tracks/${match[1]}` : null;
    }
    if (!['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'].includes(url.hostname)) return null;
    if (!/^\/[a-z\d_-]+\/[a-z\d_-]+\/?$/i.test(rawPath)) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 2 || !parts.every(part => SLUG.test(part)) || NON_USERS.has(parts[0].toLowerCase()) || NON_TRACK_NAMES.has(parts[1].toLowerCase())) return null;
    return `https://soundcloud.com/${parts.join('/')}`;
  } catch { return null; }
}

/** Extract only a public track; pasted embed HTML is never mounted or executed. */
export function soundCloudTrackInput(value: string): string | null {
  const input = value.trim();
  const direct = soundCloudTrackUrl(input); if (direct) return direct;
  if (!input || input.length > 12_000) return null;
  let source = input;
  if (/^<iframe\b/i.test(input)) {
    const template = document.createElement('template'); template.innerHTML = input;
    const frames = template.content.querySelectorAll('iframe');
    if (frames.length !== 1 || template.content.firstElementChild !== frames[0]) return null;
    source = frames[0].getAttribute('src') ?? '';
  }
  try {
    const url = new URL(source);
    if (url.origin !== PLAYER_ORIGIN || url.username || url.password || url.pathname !== '/player/' || url.searchParams.getAll('url').length !== 1) return null;
    return soundCloudTrackUrl(url.searchParams.get('url'));
  } catch { return null; }
}

/** Explicit known card fields; arbitrary card markup is never treated as an embed. */
export function characterSoundCloudTrack(character: unknown): string | null {
  const root = record(character);
  const extensions = record(root.extensions ?? record(root.data).extensions);
  const local = record(extensions.janiverse);
  // A saved null explicitly removes an imported soundtrack without destroying its source metadata.
  if (Object.prototype.hasOwnProperty.call(local, 'soundcloud_track_id')) return soundCloudTrackUrl(local.soundcloud_track_id);
  for (const namespace of ['jar_bridge', 'janitor_ai', 'janitorai', 'janitor']) {
    const track = soundCloudTrackUrl(record(extensions[namespace]).soundcloud_track_id);
    if (track) return track;
  }
  return soundCloudTrackUrl(extensions.soundcloud_track_id);
}

/** Build the official widget URL locally: no oEmbed call or autoplay. */
export function soundCloudWidgetUrl(track: unknown): string | null {
  const canonical = soundCloudTrackUrl(track); if (!canonical) return null;
  const url = new URL('/player/', PLAYER_ORIGIN);
  url.search = new URLSearchParams({
    url: canonical, auto_play: 'false', color: '#dddddd', buying: 'false', sharing: 'true', download: 'false',
    show_artwork: 'false', show_playcount: 'false', show_user: 'true', show_comments: 'false', single_active: 'true',
  }).toString();
  return url.href;
}

/** Read the enforcing HTML policies without changing them. The browser also enforces response headers. */
export function soundCloudFrameAllowed(doc: Document = document): boolean {
  const player = new URL('/player/', PLAYER_ORIGIN);
  const matches = (source: string) => {
    if (source === '*') return true;
    if (source === "'self'") return new URL(doc.baseURI).origin === PLAYER_ORIGIN;
    if (source === 'https:') return true;
    if (!source.startsWith('https://')) return false;
    try {
      const url = new URL(source);
      const host = url.hostname.startsWith('*.') ? player.hostname.endsWith(url.hostname.slice(1)) : url.hostname === player.hostname;
      const path = url.pathname === '/' || (url.pathname.endsWith('/') ? player.pathname.startsWith(url.pathname) : player.pathname === url.pathname);
      return host && url.port === player.port && path && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  };
  for (const meta of doc.querySelectorAll<HTMLMetaElement>('meta[http-equiv]')) {
    if (meta.httpEquiv.toLowerCase() !== 'content-security-policy') continue;
    const directives = new Map<string, string[]>();
    for (const directive of meta.content.split(';')) {
      const [name, ...sources] = directive.trim().split(/\s+/);
      if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources);
    }
    const sources = directives.get('frame-src') ?? directives.get('child-src') ?? directives.get('default-src');
    if (sources && !sources.some(matches)) return false;
  }
  return true;
}

type WidgetEvent = 'READY' | 'PLAY' | 'PAUSE' | 'FINISH' | 'ERROR';
type Widget = {
  bind(event: string, listener: (payload?: unknown) => void): void;
  unbind(event: string): void;
  play(): void;
  pause(): void;
  getCurrentSound(callback: (sound: unknown) => void): void;
};
type WidgetFactory = ((frame: HTMLIFrameElement) => Widget) & { Events: Record<WidgetEvent, string> };
const apiLoads = new WeakMap<Document, Promise<WidgetFactory>>();
function existingApi(doc: Document): WidgetFactory | undefined {
  const factory = record(record(doc.defaultView).SC).Widget;
  if (typeof factory !== 'function') return;
  const events = (factory as WidgetFactory).Events;
  if (events && ['READY', 'PLAY', 'PAUSE', 'FINISH', 'ERROR'].every(name => typeof events[name as WidgetEvent] === 'string')) return factory as WidgetFactory;
}

/** Load SoundCloud's documented controller once, only after an explicit music request. */
function loadWidgetApi(doc: Document): Promise<WidgetFactory> {
  const existing = existingApi(doc); if (existing) return Promise.resolve(existing);
  const pending = apiLoads.get(doc); if (pending) return pending;
  const promise = new Promise<WidgetFactory>((resolve, reject) => {
    const script = doc.createElement('script'); script.src = API_SCRIPT; script.async = true; script.referrerPolicy = 'no-referrer';
    let timer: ReturnType<typeof setTimeout>;
    const clean = () => { clearTimeout(timer); script.onload = null; script.onerror = null; };
    const fail = () => { clean(); script.remove(); reject(new Error('SoundCloud controller unavailable')); };
    script.onload = () => { const factory = existingApi(doc); if (!factory) { fail(); return; } clean(); resolve(factory); };
    script.onerror = fail; timer = setTimeout(fail, 15_000);
    try { doc.head.append(script); } catch { fail(); }
  });
  apiLoads.set(doc, promise);
  void promise.catch(() => { if (apiLoads.get(doc) === promise) apiLoads.delete(doc); });
  return promise;
}

/**
 * Compact controls with an optional official inline player. When the host's page policy forbids
 * SoundCloud's frame, Play opens the same official player in a small window instead. No polling.
 */
export function createSoundCloud(ctx: SpindleFrontendContext, options: { characterId?: string; character?: unknown } = {}) {
  let disposed = false, request = 0, playerRequest = 0;
  let initialCharacter = options.character;
  let source: { chatId: string; characterId: string; track: string; url: string; name: string } | undefined;
  let frame: HTMLIFrameElement | undefined, headerBlocked = false, popup: Window | null = null;
  let widget: Widget | undefined, api: WidgetFactory | undefined;
  let ready = false, playing = false, pending = false, inlinePlayer = false, directPlayback = false;
  const needsDirectTap = /Android/i.test(document.defaultView?.navigator.userAgent ?? '');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanups: Array<() => void> = [];
  const root = el('section', 'jb-soundcloud'); root.hidden = true; root.setAttribute('aria-label', 'Character soundtrack');
  const bar = el('div', 'jb-soundcloud-bar');
  const label = el('span', 'jb-soundcloud-label', 'Optional SoundCloud track');
  const play = el('button', 'jb-soundcloud-play', 'Play'); play.type = 'button'; play.setAttribute('aria-pressed', 'false');
  const showPlayer = el('button', 'jb-soundcloud-show', 'Player'); showPlayer.type = 'button'; showPlayer.title = 'Open SoundCloud’s controls inside this chat';
  const open = el('a', 'jb-soundcloud-open', 'SoundCloud ↗'); open.target = '_blank'; open.rel = 'noopener noreferrer'; open.referrerPolicy = 'no-referrer';
  const close = el('button', 'jb-soundcloud-close', 'Stop'); close.type = 'button'; close.hidden = true; close.title = 'Stop and unload the soundtrack';
  const status = el('p', 'jb-soundcloud-status'); status.hidden = true; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  bar.append(play, label, status, showPlayer, open, close); root.append(bar);

  function message(text: string) { status.textContent = text; status.title = text; status.hidden = !text; label.hidden = !!text; }
  const windowed = () => headerBlocked || !soundCloudFrameAllowed();
  const popupOpen = () => { try { return !!popup && !popup.closed; } catch { return false; } };
  function controls() {
    play.textContent = pending ? ready ? 'Starting…' : 'Loading…' : playing ? 'Pause' : 'Play';
    play.setAttribute('aria-pressed', String(playing));
    const inWindow = windowed();
    play.disabled = pending && !inWindow;
    play.hidden = inlinePlayer; showPlayer.hidden = inWindow; showPlayer.textContent = inlinePlayer ? 'Minimize' : 'Player';
    showPlayer.setAttribute('aria-expanded', String(inlinePlayer));
    showPlayer.title = inlinePlayer ? 'Minimize the player and keep the music playing' : 'Show SoundCloud controls inside this chat';
    showPlayer.disabled = (!frame && pending) || inWindow;
    close.hidden = !frame && !pending && !popupOpen();
  }
  function closePlayer(focus = false) {
    playerRequest++; clearTimeout(timer); timer = undefined;
    if (widget && api) for (const name of ['READY', 'PLAY', 'PAUSE', 'FINISH', 'ERROR'] as const) { try { widget.unbind(api.Events[name]); } catch { /* Removing the iframe also releases playback. */ } }
    widget = undefined; api = undefined; ready = false; playing = false; pending = false; inlinePlayer = false; directPlayback = false;
    frame?.remove(); frame = undefined; controls();
    if (focus && !play.disabled) play.focus();
  }
  function updatePolicy() {
    const allowed = !windowed();
    if (!allowed && (frame || pending)) closePlayer();
    play.title = allowed ? 'Play or pause this soundtrack. SoundCloud loads only when you press Play.' : WINDOW_TITLE;
    controls();
    return allowed;
  }
  /** The official player in its own small window. Its address is always SoundCloud's fixed player. */
  function openWindow() {
    if (!source) return;
    const url = new URL(source.url); url.searchParams.set('auto_play', 'true');
    let opened: Window | null = null;
    try { opened = document.defaultView?.open(url.href, WINDOW_NAME, WINDOW_FEATURES) ?? null; } catch { opened = null; }
    if (!opened) { message('Your browser blocked SoundCloud’s window. Allow pop-ups for Lumiverse, or use SoundCloud ↗.'); return; }
    // Keep the opener link: without it the browser silently refuses close(), and Stop could not end the music.
    popup = opened; controls();
    message('Playing in a small SoundCloud window. If it stays silent, press Play there.');
  }
  function closeWindow() {
    try { if (popupOpen()) popup!.close(); } catch { /* The window may already be gone. */ }
    popup = null;
  }
  function clear() {
    closePlayer(); closeWindow(); source = undefined; headerBlocked = false; root.hidden = true;
    root.removeAttribute('title'); open.removeAttribute('href'); label.textContent = 'Optional SoundCloud track'; label.removeAttribute('title'); message('');
  }
  function active() {
    if (options.characterId) return { chatId: `profile:${options.characterId}`, characterId: options.characterId };
    try { return ctx.getActiveChat(); } catch { return { chatId: null, characterId: null }; }
  }
  function sourceCurrent() { const snapshot = active(); return !disposed && !!source && snapshot.chatId === source.chatId && snapshot.characterId === source.characterId; }
  function playbackFailed(text: string) { closePlayer(); message(text); }
  function revealPlayer() {
    if (!frame) return;
    inlinePlayer = directPlayback = true; frame.hidden = false; frame.tabIndex = 0; frame.removeAttribute('aria-hidden'); frame.classList.add('jb-soundcloud-frame'); controls();
  }
  function minimizePlayer() {
    if (!frame) return;
    inlinePlayer = false; frame.hidden = true; frame.tabIndex = -1; frame.setAttribute('aria-hidden', 'true'); frame.classList.remove('jb-soundcloud-frame');
    controls(); message(''); showPlayer.focus();
  }
  function createFrame(visible: boolean) {
    frame = el('iframe', 'jb-soundcloud-engine'); frame.hidden = true; frame.tabIndex = -1; frame.setAttribute('aria-hidden', 'true');
    frame.title = 'SoundCloud player — tap Play to listen while chatting'; frame.referrerPolicy = 'no-referrer'; frame.loading = 'eager';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    frame.setAttribute('allow', 'autoplay'); frame.src = source!.url; root.append(frame);
    if (visible) revealPlayer();
  }
  function requestPlayback(wantPlay: boolean) {
    if (!widget || !ready || !sourceCurrent()) return;
    const engine = widget, generation = playerRequest;
    clearTimeout(timer); pending = true; controls(); message('');
    timer = setTimeout(() => {
      if (generation !== playerRequest || !sourceCurrent()) return;
      pending = false;
      if (wantPlay) { revealPlayer(); message('Tap Play in the player below to listen here.'); }
      else playbackFailed('Pause did not respond. Playback was stopped.');
    }, 4_000);
    try { if (wantPlay) engine.play(); else engine.pause(); }
    catch { clearTimeout(timer); timer = undefined; pending = false; if (wantPlay) { revealPlayer(); message('Tap Play in the player below to listen here.'); } else playbackFailed('Playback was stopped.'); }
  }
  async function loadPlayer(visible = needsDirectTap) {
    const generation = ++playerRequest; pending = true; controls(); message('');
    const current = () => generation === playerRequest && sourceCurrent();
    // Android WebView may require a gesture inside the media frame itself.
    // Show the official player before loading its optional parent controller.
    if (visible) { createFrame(true); message('Tap Play in the player below to listen while you chat.'); }
    try {
      const factory = await loadWidgetApi(document); if (!current()) return;
      if (!updatePolicy()) { pending = false; controls(); return; }
      api = factory;
      // SoundCloud owns the stream. Our small controls use only its documented Widget API.
      if (!frame) createFrame(false);
      const engine = factory(frame!); widget = engine;
      const updatePlayback = (value: boolean) => { if (!current()) return; clearTimeout(timer); timer = undefined; playing = value; pending = false; controls(); message(''); };
      engine.bind(factory.Events.PLAY, () => updatePlayback(true));
      engine.bind(factory.Events.PAUSE, () => updatePlayback(false));
      engine.bind(factory.Events.FINISH, () => updatePlayback(false));
      engine.bind(factory.Events.ERROR, () => { if (current()) playbackFailed('Track unavailable here. Open SoundCloud or try again.'); });
      timer = setTimeout(() => { if (current() && !ready) { if (directPlayback) { pending = false; controls(); message(inlinePlayer ? 'Use Play in the player below. Stop closes the player.' : 'Open Player to use SoundCloud’s controls here.'); } else playbackFailed('SoundCloud did not load. Open it or try again.'); } }, 20_000);
      engine.bind(factory.Events.READY, () => {
        if (!current() || ready) return;
        clearTimeout(timer); timer = undefined; ready = true; pending = false; controls();
        try {
          engine.getCurrentSound(sound => {
            if (!current()) return;
            const track = record(sound), user = record(track.user);
            const title = typeof track.title === 'string' ? track.title.slice(0, 200) : '';
            const author = typeof user.username === 'string' ? user.username.slice(0, 100) : '';
            label.textContent = title ? `${title}${author ? ` — ${author}` : ''}` : 'SoundCloud track';
            label.title = label.textContent;
            const permalink = soundCloudTrackUrl(track.permalink_url);
            if (permalink?.startsWith('https://soundcloud.com/')) open.href = permalink;
          });
        } catch { /* Track metadata is optional; the SoundCloud source link remains available. */ }
        // This single attempt belongs to the user's Play click, never to chat opening or refresh.
        if (directPlayback) { if (inlinePlayer) message('Tap Play in the player below to listen while you chat.'); }
        else requestPlayback(true);
      });
      controls();
    } catch { if (current()) { if (directPlayback && frame) { pending = false; controls(); message(inlinePlayer ? 'Use Play in the player below. Stop closes the player.' : 'Open Player to use SoundCloud’s controls here.'); } else playbackFailed('Player could not load. Open SoundCloud or try again.'); } }
  }
  play.addEventListener('click', () => {
    if (!sourceCurrent()) { clear(); void load(); return; }
    if (!updatePolicy()) { openWindow(); return; }
    if (pending) return;
    if (frame && directPlayback && (!widget || !ready)) { revealPlayer(); message('Tap Play in the player below to listen here.'); return; }
    if (!widget || !ready) { void loadPlayer(); return; }
    requestPlayback(!playing);
  });
  showPlayer.addEventListener('click', () => {
    if (!sourceCurrent() || !updatePolicy()) return;
    if (frame) { if (inlinePlayer) minimizePlayer(); else { revealPlayer(); message(playing ? '' : 'Tap Play in the player below to listen here.'); } }
    else if (!pending) void loadPlayer(true);
  });
  close.addEventListener('click', () => { closeWindow(); closePlayer(true); message(''); updatePolicy(); });
  // Closing SoundCloud's window by hand brings the user back here; hide Stop then.
  const refocus = () => { if (popup && !popupOpen()) { popup = null; controls(); if (status.textContent.startsWith('Playing in a small')) message(''); } };
  document.defaultView?.addEventListener('focus', refocus);
  cleanups.push(() => document.defaultView?.removeEventListener('focus', refocus));
  open.addEventListener('click', event => { if (!sourceCurrent()) { event.preventDefault(); clear(); void load(); } });
  const onPolicyViolation = (event: Event) => {
    const violation = event as SecurityPolicyViolationEvent;
    if (pending && violation.disposition !== 'report' && ['script-src', 'script-src-elem'].includes(violation.effectiveDirective) && [API_SCRIPT, PLAYER_ORIGIN].includes(violation.blockedURI)) {
      if (directPlayback && frame) { playerRequest++; pending = false; controls(); message(inlinePlayer ? 'Use Play in the player below. Stop closes the player.' : 'Open Player to use SoundCloud’s controls here.'); }
      else { closePlayer(); message('SoundCloud’s controller is blocked by this site’s script policy. Open SoundCloud to listen.'); }
      return;
    }
    if (!frame || violation.disposition === 'report' || !['frame-src', 'child-src', 'default-src'].includes(violation.effectiveDirective)) return;
    try { if (new URL(violation.blockedURI).origin !== PLAYER_ORIGIN) return; } catch { return; }
    headerBlocked = true; closePlayer(); updatePolicy(); message('This Lumiverse blocks players inside the chat. Press Play to open SoundCloud in a small window.');
  };
  document.addEventListener('securitypolicyviolation', onPolicyViolation);
  cleanups.push(() => document.removeEventListener('securitypolicyviolation', onPolicyViolation));
  async function load() {
    const generation = ++request;
    if (disposed) return;
    const snapshot = active();
    if (!source || source.chatId !== snapshot.chatId || source.characterId !== snapshot.characterId) clear();
    if (!snapshot.chatId || !snapshot.characterId) { clear(); return; }
    const current = () => !disposed && generation === request && active().chatId === snapshot.chatId && active().characterId === snapshot.characterId;
    try {
      const supplied = initialCharacter; initialCharacter = undefined;
      const character = record(supplied ?? await ctx.characters.get(snapshot.characterId));
      if (!current()) return;
      if (typeof character.id === 'string' && character.id !== snapshot.characterId) { clear(); return; }
      const track = characterSoundCloudTrack(character); const url = soundCloudWidgetUrl(track); if (!track || !url) { clear(); return; }
      const name = typeof character.name === 'string' ? character.name.slice(0, 200) : '';
      if (source && source.track !== track) clear();
      source = { chatId: snapshot.chatId, characterId: snapshot.characterId, track, url, name };
      open.href = track.startsWith('https://soundcloud.com/') ? track : url;
      root.title = 'Character soundtrack on SoundCloud';
      open.setAttribute('aria-label', name ? `Open ${name} soundtrack on SoundCloud in a new tab` : 'Open character soundtrack on SoundCloud in a new tab');
      root.setAttribute('aria-label', name ? `${name} soundtrack` : 'Character soundtrack'); root.hidden = false; updatePolicy();
    // One failed re-read of the same card must not stop its music; clear() above already ran for a different one.
    } catch { if (current() && !source) clear(); }
  }
  if (!options.characterId && ctx.state?.subscribe) {
    try { cleanups.push(ctx.state.subscribe('chat.active', () => { void load(); })); } catch { /* Older host: explicit refresh remains available. */ }
  }
  if (ctx.events?.on) {
    for (const event of ['CHAT_CHANGED', 'CHAT_DELETED', 'CHARACTER_EDITED', 'CHARACTER_DELETED', 'CHARACTER_LIBRARY_CHANGED']) {
      cleanups.push(ctx.events.on(event, value => {
        if (event === 'CHARACTER_DELETED' && source) { const gone = record(value); if ([gone.id, gone.characterId, record(gone.character).id].includes(source.characterId)) clear(); }
        void load();
      }));
    }
  }
  void load();
  return {
    root,
    refresh() { if (!disposed) void load(); },
    close() { if (!disposed) { closeWindow(); closePlayer(); message(''); updatePolicy(); } },
    destroy() { if (disposed) return; disposed = true; request++; clear(); cleanups.splice(0).forEach(cleanup => cleanup()); root.remove(); },
  };
}
