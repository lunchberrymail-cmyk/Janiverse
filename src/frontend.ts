import { manageDialog } from './dialog';
import { uiScale } from './guide-text';
import type { SpindleFrontendContext, SpindleHostSurfaceRef, SpindleModalHandle } from 'lumiverse-spindle-types';
import uiCSS from './ui.css' with { type: 'text' };
import themeCSS from './theme.css' with { type: 'text' };
import layoutCSS from './layout.css' with { type: 'text' };
import { watchThemeMessages } from './theme-messages';
import settingsCSS from './settings.css' with { type: 'text' };
import chatToolsCSS from './chat-tools.css' with { type: 'text' };
import homeBannerCSS from './home-banner.css' with { type: 'text' };
import cardImportCSS from './card-import.css' with { type: 'text' };
import myChatsCSS from './my-chats.css' with { type: 'text' };
import soundCloudCSS from './soundcloud.css' with { type: 'text' };
import customizeCSS from './customize.css' with { type: 'text' };
import characterCreateCSS from './character-create.css' with { type: 'text' };
import personaCreateCSS from './persona-create.css' with { type: 'text' };
import tutorialCSS from './feature-tutorials.css' with { type: 'text' };
import welcomeCSS from './welcome.css' with { type: 'text' };
import visualCSS from './visual-style.css' with { type: 'text' };
import characterProfileCSS from './character-profile.css' with { type: 'text' };
import guidedSetupCSS from './guided-setup.css' with { type: 'text' };
import connectionTutorialCSS from './connection-tutorial.css' with { type: 'text' };
import importTutorialCSS from './import-tutorial.css' with { type: 'text' };
import cardSetupCSS from './card-setup.css' with { type: 'text' };
import { createCardSetup } from './card-setup';
import { openPresetSamplerGuide } from './preset-sampler-guide';
import type { ImportGuideAttachment } from './import-tutorial';
import { mountProfileChats } from './profile-chats';
import frauncesFont from '../assets/fonts/fraunces-latin.woff2';
import juraFont from '../assets/fonts/jura-latin.woff2';
import { createChatMemory } from './memory';
import { createPromptSettings } from './prompt-settings';
import { icon } from './icons';
import { createBrand } from './brand';
import { createChatTools } from './chat-tools';
import { createHomeBanner, createMemoryPromo, createPresetPromo } from './home-banner';
import { createCardImport } from './card-import';
import { createMyChats } from './my-chats';
import { createSoundCloud } from './soundcloud';
import { mountCharacterProfile } from './character-profile';
import { mountCharacterDelete } from './character-delete';
import { createCustomize } from './customize';
import { createSettingsWindow } from './settings-window';
import { creatorAttribution, type CreatorAttribution } from './creator-attribution';
import { createCharacterCreate } from './character-create';
import { createPersonaCreate, consumePersonaSetupHandoff, reloadForPersonaSetup } from './persona-create';
import { openFeatureTutorial, type TutorialFeature } from './feature-tutorials';
import { tutorialScreenshots } from './tutorial-screenshots';
import { readOptionalState, subscribeOptionalState } from './optional-state';
import { createWelcome } from './welcome';
import { createTagFilter } from './tag-filter';
import { openCopyCleanup } from './copy-cleanup';
import { openGlossary } from './glossary';
import { openCharacterChoice } from './character-choice';
import { mountLumiverseWay, openLumiverseWays, type LumiverseWay } from './lumiverse-ways';
import { groupCharacters, type CharacterGroup, type CharacterSignatureCache, type CharacterSummary } from './character-library';

type Character = CharacterSummary;
type View = 'browse' | 'chats';
const pageSize = 24;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag); node.className = cls; node.textContent = text; return node;
}
function button(text: string, action: () => void, cls = 'jb-button') {
  const node = el('button', cls, text); node.type = 'button'; node.addEventListener('click', action); return node;
}
/** Menus hang from the right of their button; on a phone the button can sit at the left edge, so slide the menu back on screen. */
function keepMenuOnScreen(menu: HTMLElement) {
  menu.style.right = '';
  const left = menu.getBoundingClientRect().left;
  if (left < 8) menu.style.right = `${(left - 8) / uiScale()}px`;
}
function plain(value = '') { return value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); }
function payload(value: unknown): Record<string, unknown> { return value && typeof value === 'object' ? value as Record<string, unknown> : {}; }

/** A visual home/navigation layer using public extension slots. Native chat rendering stays mounted. */
export function setup(ctx: SpindleFrontendContext) {
  let disposed = false, view: View = 'browse', offset = 0, total = 0, filter = 'all', request = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined, controller: AbortController | undefined;
  let libraryRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  let modal: SpindleModalHandle | undefined;
  let glossaryWindow: SpindleModalHandle | undefined, createChoice: SpindleModalHandle | undefined, waysWindow: SpindleModalHandle | undefined;
  /** Teaching the native spot: a guide when one exists, otherwise the native panel itself. */
  const wayActions = { show: (way: LumiverseWay) => {
    if (disposed) return false;
    if (way.tutorial) { openTutorial(way.tutorial); return true; }
    return way.ref ? invoke(way.ref) : false;
  } };
  let tutorialWindow: ReturnType<typeof openFeatureTutorial> | undefined;
  let tutorialRequest = 0;
  const cleanups: Array<() => void> = [];
  const notePreviews = new Map<string, { revision: number | undefined; text: string; creator?: CreatorAttribution }>();
  const signatures: CharacterSignatureCache = new Map();
  let libraryCache: { key: string; groups: CharacterGroup[]; cardCount: number; hiddenCount: number } | undefined;
  let indexCache: { key: string; characters: Character[] } | undefined;
  const dropLibrary = () => { libraryCache = undefined; indexCache = undefined; };
  const favoriteWrites = new Map<string, boolean>();
  let favoriteQueue = Promise.resolve();
  const favoriteHearts = new Set<() => void>();
  const mounts = [ctx.ui.mount('landing_header'), ctx.ui.mount('chat_header_left'), ctx.ui.mount('landing_hero')];
  const oldView = document.documentElement.getAttribute('data-janitor-bridge-view');
  const settingsWindow = createSettingsWindow(ctx, {
    hasChat: () => !!ctx.getActiveChat()?.chatId && location.pathname.startsWith('/chat/'),
    navigate: section => {
      if (section === 'memory') { const chatId = ctx.getActiveChat()?.chatId; if (chatId) openMemory(chatId); }
      else if (section === 'customize') openCustomize();
      else openSettings();
    },
  });
  const memory = createChatMemory(settingsWindow.context('memory'), {
    mountPromo: (target, unsaved) => {
      const promo = createMemoryPromo(ctx, { invoke: async ref => {
        const opened = await invoke(ref);
        // Collapsing keeps an unsaved note; closing would throw it away.
        if (opened) { if (unsaved()) settingsWindow.collapse(); else settingsWindow.close(); }
        return opened;
      } });
      target.append(promo.root);
      return promo;
    },
    nativeWay: (target, close) => mountLumiverseWay(target, 'memory', wayActions, close),
  });
  const chatTools = createChatTools(ctx, {
    openSettings: () => openPrompt('prompt'),
    openGeneration: () => openPrompt('generation'),
    openMemory: () => { const chatId = ctx.getActiveChat()?.chatId; if (chatId) openMemory(chatId); },
    openPersonas: () => invoke({ kind: 'drawer_tab', id: 'personas' }),
    openTutorial,
    beforeOpenHelp: () => { tutorialWindow?.destroy(); cardSetup.close(); },
    openGlossary: () => openGlossaryWindow(),
    openChecklist: () => { setView('browse'); homeBanner.reviewSetup(); },
    openPersonaCreate: () => personaCreate.open(),
    openLumiverseWays: () => { waysWindow?.dismiss(); waysWindow = openLumiverseWays(ctx, wayActions); },
    invoke,
  });
  const promptSettings = createPromptSettings(settingsWindow.context('settings'), {
    nativeWay: (target, close) => mountLumiverseWay(target, 'prompt', wayActions, close),
    openSamplerGuide: presetName => {
      tutorialWindow?.destroy(); const request = ++tutorialRequest;
      tutorialWindow = openPresetSamplerGuide(ctx, { presetName,
        openPreset: async () => { const opened = await invoke({ kind: 'drawer_tab', id: 'loom' }); if (opened && !disposed) settingsWindow.close(); return opened; },
        onClose: () => { if (request === tutorialRequest) tutorialWindow = undefined; },
      });
    },
    openPresetManager: () => {
      void invoke({ kind: 'drawer_tab', id: 'loom' }).then(opened => {
        if (opened) { settingsWindow.close(); openTutorial('presets'); }
      });
    },
    openIllarinSettings: () => {
      void invoke({ kind: 'settings_tab', id: 'illarin' }, { anchorId: 'setsec-illarin-general' }).then(opened => {
        if (opened) settingsWindow.close();
      });
    },
  });
  const customize = createCustomize(ctx, { settings: () => openPrompt('generation'), memory: chatId => openMemory(chatId) });
  function openSettings() {
    if (disposed || settingsWindow.busy()) return;
    const editor = settingsWindow.context('settings').ui.showModal({ title: 'Prompt and generation settings' });
    editor.root.classList.add('jb-settings', 'jb-settings-combined');
    const promo = createPresetPromo(ctx); editor.root.append(promo.root);
    const preferences = promptSettings.mount(editor.root);
    const footer = editor.root.querySelector<HTMLElement>('.jb-prompt-settings-inline > .jb-settings-actions');
    if (footer) {
      footer.classList.add('jb-settings-window-footer', 'jb-settings');
      const savePreferences = footer.querySelector<HTMLButtonElement>('.jb-settings-save');
      if (savePreferences) savePreferences.textContent = 'Save prompt & generation';
      editor.root.closest('.jb-settings-window-root')?.append(footer);
    }
    editor.onDismiss(() => { preferences.destroy(); promo.destroy(); footer?.remove(); });
  }
  function openConnections() {
    if (disposed) return;
    void invoke({ kind: 'drawer_tab', id: 'connections' }).then(opened => {
      if (opened) settingsWindow.close();
    });
  }
  // Replacing an editor aborts its native writes, so these wait for a running save.
  function openPrompt(tab: 'prompt' | 'generation', character?: { id: string; name: string }) { if (!settingsWindow.busy()) promptSettings.open(tab, character); }
  function openMemory(chatId: string) { if (!settingsWindow.busy()) memory.open(chatId); }
  function openCustomize() {
    if (settingsWindow.busy()) return;
    settingsWindow.dismissEditor();
    const panel = customize.open();
    if (panel) settingsWindow.adoptCustomize(panel, () => customize.close());
  }
  const cardImport = createCardImport(ctx, {
    onImported: () => { dropLibrary(); offset = 0; void loadCharacters(); },
    openCharacter: id => {
      void ctx.characters.get(id).then(value => {
        const character = payload(value);
        if (!disposed && typeof character.id === 'string' && typeof character.name === 'string') preview(character as Character);
      }).catch(() => { if (!disposed) status.textContent = 'Could not open the imported character. It is saved in your character library.'; });
    },
  });
  const characterCreate = createCharacterCreate(ctx, {
    nativeWay: (target, close) => mountLumiverseWay(target, 'character', wayActions, close),
    onEdited: id => { dropLibrary(); signatures.delete(id); notePreviews.delete(id); if (view === 'browse') void loadCharacters(); },
    onCreated: () => { dropLibrary(); offset = 0; void loadCharacters(); },
    openCharacter: id => {
      void ctx.characters.get(id).then(value => {
        const character = payload(value);
        if (!disposed && typeof character.id === 'string' && typeof character.name === 'string') preview(character as Character);
      }).catch(() => { if (!disposed) status.textContent = 'Your character is saved. Open it from the character library.'; });
    },
  });
  const personaCreate = createPersonaCreate(ctx, {
    openPersonas: () => invoke({ kind: 'drawer_tab', id: 'personas' }),
    finishSetup: () => reloadForPersonaSetup(window.sessionStorage, () => window.location.reload()),
    nativeWay: (target, close) => mountLumiverseWay(target, 'persona', wayActions, close),
  });
  cleanups.push(ctx.dom.addStyle(characterCreateCSS), ctx.dom.addStyle(personaCreateCSS), ctx.dom.addStyle(tutorialCSS), ctx.dom.addStyle(welcomeCSS), ctx.dom.addStyle(chatToolsCSS));
  cleanups.push(ctx.dom.addStyle(themeCSS), ctx.dom.addStyle(layoutCSS), ctx.dom.addStyle(uiCSS), ctx.dom.addStyle(settingsCSS), ctx.dom.addStyle(homeBannerCSS), ctx.dom.addStyle(cardImportCSS), ctx.dom.addStyle(myChatsCSS), ctx.dom.addStyle(soundCloudCSS), ctx.dom.addStyle(customizeCSS), watchThemeMessages());
  cleanups.push(ctx.dom.addStyle(visualCSS.replace('__JB_FRAUNCES__', frauncesFont).replace('__JB_JURA__', juraFont)));
  cleanups.push(ctx.dom.addStyle(characterProfileCSS));
  cleanups.push(ctx.dom.addStyle(guidedSetupCSS));
  cleanups.push(ctx.dom.addStyle(connectionTutorialCSS));
  cleanups.push(ctx.dom.addStyle(importTutorialCSS));
  cleanups.push(ctx.dom.addStyle(cardSetupCSS));
  const status = el('p', 'jb-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const navButtons: Array<{ node: HTMLButtonElement; view: View }> = [];
  let toast: HTMLElement | undefined, toastTimer: ReturnType<typeof setTimeout> | undefined;
  // The Home status line is off screen inside chats, so failures there also float briefly.
  function report(message: string) {
    if (disposed) return;
    status.textContent = message;
    if (location.pathname === '/') return;
    toast ??= el('p', 'jb-toast'); toast.setAttribute('role', 'status'); toast.textContent = message; document.body.append(toast);
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast?.remove(), 6000);
  }
  async function invoke(ref: SpindleHostSurfaceRef, params?: Record<string, string>) {
    if (!ctx.host.surfaces?.list([ref.kind]).some(s => s.id === ref.id && s.invocable !== false)) {
      report('This shortcut is unavailable. Open the same tool from Lumiverse’s sidebar.'); return false;
    }
    try { await ctx.host.surfaces.invoke(ref, params); return true; }
    catch { report('Could not open that tool. Please try again from the sidebar.'); return false; }
  }
  /** Ask for a permission when a feature needs it; the host refuses these actions without it. */
  async function allowed(permission: 'chats' | 'characters', reason: string): Promise<boolean> {
    try {
      if ((await ctx.permissions.getGranted()).includes(permission)) return true;
      try { await ctx.permissions.request([permission], { reason }); } catch { /* Declined; the check below decides. */ }
      return (await ctx.permissions.getGranted()).includes(permission);
    } catch { return false; }
  }
  async function startChat(characterId: string): Promise<boolean> {
    const granted = await allowed('chats', 'Start the conversation you asked for.');
    if (disposed) return false;
    if (!granted) { report('Enable the extension’s Chats permission in Extensions to start chats here.'); return false; }
    return invoke({ kind: 'entity_action', id: 'character_chat' }, { characterId, mode: 'new' });
  }
  let startingGroup = false;
  async function startGroupChat(members: readonly string[], greeting: string, name: string): Promise<boolean> {
    if (startingGroup) return false;
    startingGroup = true;
    try {
      const ids = [...new Set(members)];
      if (ids.length < 2) { report('A group chat needs at least two characters. Add one to this group first.'); return false; }
      if (!await allowed('chats', 'Start the group conversation you asked for.')) { report('Enable the extension’s Chats permission in Extensions to start chats here.'); return false; }
      if (disposed) return false;
      const response = await fetch('/api/v1/chats/group', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ character_ids: ids, name: name || 'Group chat', ...(ids.includes(greeting) ? { greeting_character_id: greeting } : {}) }) });
      if (!response.ok) throw new Error('group');
      const chatId = payload(await response.json()).id; if (disposed) return false;
      if (typeof chatId !== 'string' || !chatId) throw new Error('group');
      if (!await invoke({ kind: 'route', id: '/chat/:chatId' }, { chatId })) report('Your new group chat is ready in My Chats.');
      return true;
    } catch { report('Could not confirm the new group chat. Check My Chats before trying again.'); return false; }
    finally { startingGroup = false; }
  }
  /** New Chat from inside a chat: a group starts the same group again, never a solo chat with one member. */
  async function startSameChat() {
    const active = ctx.getActiveChat(); if (!active?.chatId || !active.characterId) return;
    let chat: Record<string, unknown>;
    try {
      const response = await fetch(`/api/v1/chats/${encodeURIComponent(active.chatId)}?messages=false`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('read');
      chat = payload(await response.json());
    } catch { report('Could not read this chat, so no new one was started. Please try again.'); return; }
    if (disposed) return;
    const metadata = payload(chat.metadata);
    if (metadata.group !== true) { await startChat(active.characterId); return; }
    const members = Array.isArray(metadata.character_ids) ? metadata.character_ids.filter((id): id is string => typeof id === 'string' && !!id) : [];
    await startGroupChat(members, typeof chat.character_id === 'string' ? chat.character_id : active.characterId, typeof chat.name === 'string' ? chat.name : '');
  }
  function openImport(guide?: ImportGuideAttachment) {
    if (!guide) { if (cardSetup.consumeMenuImport()) return; cardSetup.close(); }
    cardImport.open(guide);
  }
  async function openHistory() {
    const jar = ctx.host.surfaces?.list(['drawer_tab']).find(surface => surface.invocable !== false && surface.keywords?.includes('jar_bridge') && surface.keywords?.includes('jar-bridge-import'));
    if (!jar) return false;
    if (jar.keywords?.includes('jar-bridge-guided-import') && ctx.events?.emit) { ctx.events.emit('jar_bridge:open_import', {}); return true; }
    return invoke({ kind: 'drawer_tab', id: jar.id });
  }
  function openTutorial(feature: TutorialFeature) {
    cardSetup.close();
    if (feature === 'import') { tutorialWindow?.destroy(); cardSetup.open(); return; }
    launchTutorial(feature);
  }
  function launchTutorial(feature: TutorialFeature) {
    tutorialWindow?.destroy();
    const request = ++tutorialRequest;
    tutorialWindow = openFeatureTutorial(ctx, feature, { invoke, openImport, openHistory, openHistoryTutorial: () => openTutorial('history'), openCardTutorial: () => openTutorial('import'), screenshots: tutorialScreenshots,
      onClose: () => { if (request === tutorialRequest) tutorialWindow = undefined; },
    });
  }
  function openCreateChoice() {
    if (disposed) return;
    createChoice?.dismiss();
    const opened = openCharacterChoice(ctx, {
      openForm: () => characterCreate.open(),
      openEditor: async () => { if (!await invoke({ kind: 'drawer_tab', id: 'characters' })) return false; if (!disposed) openTutorial('character'); },
    });
    createChoice = opened; opened.onDismiss(() => { if (createChoice === opened) createChoice = undefined; });
  }
  function openGlossaryWindow() {
    if (disposed) return;
    cardSetup.close(); tutorialWindow?.destroy(); glossaryWindow?.dismiss();
    const opened = openGlossary(ctx, { invoke, actions: {
      home: () => { setView('browse'); },
      myChats: () => { setView('chats'); },
      createCharacter: () => { openCreateChoice(); },
      importCards: () => { openImport(); },
      importHistory: async () => { if (!await openHistory().catch(() => false) && !disposed) openTutorial('history'); },
      prompt: () => { openPrompt('prompt'); },
      generation: () => { openPrompt('generation'); },
      memory: () => { const chatId = ctx.getActiveChat()?.chatId; if (!chatId) return false; openMemory(chatId); },
      customize: () => { openCustomize(); },
      replies: () => { chatTools.openHelp('lumiverse'); },
    } });
    glossaryWindow = opened; opened.onDismiss(() => { if (glossaryWindow === opened) glossaryWindow = undefined; });
  }
  function setView(next: View, navigate = true) {
    soundCloud.close();
    view = next; document.documentElement.setAttribute('data-janitor-bridge-view', view);
    navButtons.forEach(({ node, view: target }) => {
      node.classList.toggle('jb-selected', target === view); node.setAttribute('aria-current', target === view ? 'page' : 'false');
    });
    if (navigate && location.pathname !== '/') void invoke({ kind: 'route', id: '/' });
    if (next === 'chats' && location.pathname === '/') myChats.activate(); else myChats.deactivate();
    if (next === 'browse' && location.pathname === '/') { void loadCharacters(); void loadRecent(); homeBanner.activate(); }
    else homeBanner.deactivate();
  }
  const masthead = el('div', 'jb-home-masthead');
  const nav = el('nav', 'jb-nav'); nav.setAttribute('aria-label', 'Main navigation');
  for (const [text, target] of [['Home', 'browse'], ['My Chats', 'chats']] as const) {
    const node = button(text, () => setView(target), 'jb-nav-link'); navButtons.push({ node, view: target }); nav.append(node);
  }
  const more = el('details', 'jb-more'); const moreLabel = el('summary', '', 'More'); const menu = el('div', 'jb-more-menu');
  let importMenuItem: HTMLButtonElement | undefined;
  for (const [label, action] of [
    ['Import characters', openImport],
    ['Import old chats', () => { void openHistory().catch(() => false).then(opened => { if (!opened && !disposed) openTutorial('history'); }); }],
    ['API Settings', openConnections],
    ['Prompt & generation', () => openPrompt('prompt')],
    ['Help', () => chatTools.openHelp('start')],
  ] as const) {
    const item = button(label, () => { more.open = false; action(); }, 'jb-menu-link');
    if (label === 'Import characters') { importMenuItem = item; item.setAttribute('aria-label', label); }
    menu.append(item);
  }
  more.append(moreLabel, menu); more.addEventListener('toggle', () => { if (more.open) keepMenuOnScreen(menu); });
  const cardSetup = createCardSetup(ctx, {
    showImportMenu: () => { setView('browse'); moreLabel.scrollIntoView({ block: 'nearest', inline: 'nearest' }); more.open = true; importMenuItem?.classList.add('jb-card-import-target'); importMenuItem?.focus({ preventScroll: true }); },
    clearImportMenu: () => { if (importMenuItem?.classList.contains('jb-card-import-target')) { importMenuItem.classList.remove('jb-card-import-target'); more.open = false; } },
    openImportGuide: () => launchTutorial('import'),
    openCharacters: () => invoke({ kind: 'drawer_tab', id: 'characters' }),
  });
  more.addEventListener('keydown', event => { if (event.key === 'Escape' && more.open) { event.preventDefault(); event.stopPropagation(); more.open = false; moreLabel.focus(); } });
  const create = button('Create a Character', () => openCreateChoice(), 'jb-create-link');
  masthead.append(nav);
  mounts[0].append(createBrand(() => { if (!disposed) setView('browse'); }), masthead);

  const chatHeader = el('header', 'jb-chat-header');
  const chatBar = el('div', 'jb-chat-bar'); const chatRight = el('div', 'jb-chat-right');
  const back = button('‹ Back', () => setView('chats'), 'jb-back');
  const api = button('API Settings', openConnections, 'jb-api-status'); api.setAttribute('aria-label', 'API Settings');
  const helpButton = button('Help', () => { chatMenu.open = false; chatTools.openHelp(); }, 'jb-chat-help-button'); helpButton.setAttribute('aria-label', 'Chat tools & help'); helpButton.title = 'Chat tools & help';
  const chatMenu = el('details', 'jb-more jb-chat-menu'); const chatMenuLabel = el('summary', '', '☰'); chatMenuLabel.setAttribute('aria-label', 'Chat menu');
  chatMenuLabel.replaceChildren(icon('menu'));
  const chatMenuItems = el('div', 'jb-more-menu'); chatMenuItems.setAttribute('role', 'menu'); chatMenuItems.setAttribute('aria-label', 'Chat actions');
  const chatAction = (label: string, action: () => void, picture: Parameters<typeof icon>[0]) => {
    const item = button(label, () => { chatMenu.open = false; action(); }, 'jb-menu-link'); item.setAttribute('role', 'menuitem'); item.prepend(icon(picture)); chatMenuItems.append(item); return item;
  };
  chatAction('Settings', openSettings, 'settings');
  chatAction('Generation settings', () => openPrompt('generation'), 'prompt');
  const memoryMenuItem = chatAction('Chat Memory', () => { const chatId = ctx.getActiveChat()?.chatId; if (chatId) openMemory(chatId); }, 'memory');
  chatAction('Customize', openCustomize, 'customize');
  chatAction('New Chat', () => { void startSameChat(); }, 'new-chat');
  chatAction('All Chats', () => setView('chats'), 'all-chats');
  chatMenu.append(chatMenuLabel, chatMenuItems); chatMenu.addEventListener('toggle', () => { if (chatMenu.open) keepMenuOnScreen(chatMenuItems); }); chatRight.append(api, helpButton, chatMenu); chatBar.append(back, chatRight);
  chatMenu.addEventListener('keydown', event => {
    if (event.key === 'Escape' && chatMenu.open) { event.preventDefault(); event.stopPropagation(); chatMenu.open = false; chatMenuLabel.focus(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const choices = [...chatMenuItems.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (!choices.length) return;
    event.preventDefault(); event.stopPropagation(); chatMenu.open = true;
    const index = choices.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : index < 0 ? (event.key === 'ArrowUp' ? choices.length - 1 : 0) : (index + (event.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length;
    choices[next].focus();
  });
  // Plain <details> menus stay open until pressed again; close them when the person clicks elsewhere.
  const closeMenus = (event: Event) => {
    const target = event.target as Node | null;
    if (chatMenu.open && !chatMenu.contains(target)) chatMenu.open = false;
    // The card guide holds More open on purpose while it points at the import item.
    if (more.open && !more.contains(target) && !importMenuItem?.classList.contains('jb-card-import-target')) more.open = false;
  };
  document.addEventListener('pointerdown', closeMenus, true); cleanups.push(() => document.removeEventListener('pointerdown', closeMenus, true));
  const chatTitle = button('Conversation', () => { void invoke({ kind: 'drawer_tab', id: 'profile' }); }, 'jb-chat-title');
  const soundCloud = createSoundCloud(ctx);
  chatBar.insertBefore(chatTitle, chatRight);
  chatHeader.append(chatBar, soundCloud.root); mounts[1].append(chatHeader);
  let titleRequest = 0;
  async function refreshChatHeader() {
    const active = ctx.getActiveChat(); const generation = ++titleRequest;
    memoryMenuItem.disabled = !active?.chatId;
    chatTitle.textContent = 'Conversation';
    if (active?.characterId) {
      try { const character = payload(await ctx.characters.get(active.characterId)); if (!disposed && generation === titleRequest && typeof character.name === 'string') chatTitle.textContent = character.name; } catch { /* Native profile stays available. */ }
    }
  }
  let connectionRequest = 0;
  function renderConnection(connection: Record<string, unknown>) {
    const model = typeof connection.model === 'string' ? connection.model : '';
    const provider = typeof connection.provider === 'string' ? connection.provider : '';
    const providerNames: Record<string, string> = { custom: 'proxy', openai: 'OpenAI', openrouter: 'OpenRouter', nanogpt: 'NanoGPT', google_vertex: 'Vertex', google: 'Gemini', anthropic: 'Claude', deepseek: 'DeepSeek', zai: 'Z.AI', chutes: 'Chutes' };
    api.textContent = model || provider ? `using ${providerNames[provider] || provider || 'API'}` : 'API not ready · Set up';
    api.classList.toggle('jb-api-missing', !model && !provider);
    api.title = model || provider ? `API Settings: ${provider}${model ? ` / ${model}` : ''}` : 'Choose a provider and model';
  }
  async function refreshConnection() {
    const generation = ++connectionRequest;
    const connection = payload(readOptionalState(ctx, 'connections.active', null));
    const active = ctx.getActiveChat();
    renderConnection(connection);
    if (!active?.chatId) return;
    try {
      const chatResponse = await fetch(`/api/v1/chats/${encodeURIComponent(active.chatId)}?messages=false`, { credentials: 'same-origin' });
      if (!chatResponse.ok || disposed || generation !== connectionRequest) return;
      const chat = payload(await chatResponse.json()), metadata = payload(chat.metadata);
      if (disposed || generation !== connectionRequest) return;
      // A group belongs to several characters, so its own name is the title.
      if (metadata.group === true) { titleRequest++; chatTitle.textContent = typeof chat.name === 'string' && chat.name || 'Group chat'; }
      const profileId = typeof metadata.connection_profile_id === 'string' ? metadata.connection_profile_id : '';
      const model = typeof metadata.connection_model === 'string' ? metadata.connection_model : '';
      if (!profileId) { if (model) renderConnection({ ...connection, model }); return; }
      const response = await fetch(`/api/v1/connections/${encodeURIComponent(profileId)}`, { credentials: 'same-origin' });
      if (!response.ok) return;
      const profile = payload(await response.json());
      if (!disposed && generation === connectionRequest) renderConnection({ ...profile, ...(model ? { model } : {}) });
    } catch { /* The settings dialog reports unavailable saved configurations. */ }
  }
  const home = el('section', 'jb-home'); home.setAttribute('aria-label', 'Character browsing');
  const homeBanner = createHomeBanner(ctx, { openApi: openConnections, openImport: () => openTutorial('import'), openPersona: () => personaCreate.open(), openPrompt: () => openPrompt('prompt'), openHelp: () => chatTools.openHelp('start'),
    chooseCharacter: () => { grid.scrollIntoView({ block: 'start' }); grid.querySelector<HTMLButtonElement>('h3 button')?.focus({ preventScroll: true }); },
  }); home.append(homeBanner.root);
  const recentSection = el('section', 'jb-recent-section'); const recentHeading = el('div', 'jb-section-heading');
  recentHeading.append(el('h2', '', 'My chats'), button('View all →', () => setView('chats'), 'jb-text-button'));
  const recent = el('div', 'jb-recent'); recentSection.append(recentHeading, recent); home.append(recentSection);
  const heading = el('div', 'jb-browse-heading'); const title = el('div');
  const browseTitle = el('h2', '', 'All Characters'); title.append(el('div', 'jb-eyebrow', 'CHARACTERS'), browseTitle);
  title.append(el('p', 'jb-browse-help', 'Your saved character cards, including cards you haven’t chatted with yet.'));
  heading.append(title);
  const tools = el('div', 'jb-tools'); const filters = el('div', 'jb-filters'); filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', 'Filter characters');
  const allButton = button('All characters', () => chooseFilter('all'), 'jb-filter jb-selected');
  const favoriteButton = button('♥ Favorites', () => chooseFilter('favorites'), 'jb-filter');
  allButton.setAttribute('aria-pressed', 'true'); favoriteButton.setAttribute('aria-pressed', 'false'); const tagFilter = createTagFilter(ctx, () => { offset = 0; void loadCharacters(); }); cleanups.push(() => tagFilter.destroy());
  filters.append(allButton, favoriteButton, tagFilter.toggle);
  const searchLabel = el('label', 'jb-search'); searchLabel.append(el('span', 'jb-sr-only', 'Search characters'));
  const search = el('input'); search.type = 'search'; search.placeholder = 'Search for characters or creators…'; search.maxLength = 256; searchLabel.append(search);
  const sort = el('select', 'jb-sort'); sort.setAttribute('aria-label', 'Sort characters');
  for (const [value, text] of [['created', 'Newest added'], ['name', 'Name A–Z']]) { const option = el('option', '', text); option.value = value; sort.append(option); }
  masthead.append(searchLabel, create, more); heading.append(sort); tools.append(filters); home.append(tools, tagFilter.root, heading);
  const grid = el('div', 'jb-grid'); const count = el('p', 'jb-count');
  let cardCleanups: Array<() => void> = [];
  function disposeCards() { const previous = cardCleanups; cardCleanups = []; previous.forEach(cleanup => cleanup()); }
  cleanups.push(disposeCards);
  const paging = el('div', 'jb-paging'); const pageLabel = el('span');
  const previous = button('← Previous', () => { offset = Math.max(0, offset - pageSize); void loadCharacters(); });
  const next = button('Next →', () => { offset += pageSize; void loadCharacters(); }); paging.append(previous, pageLabel, next);
  home.append(status, count, grid, paging); mounts[2].append(home);
  const myChats = createMyChats(ctx, {
    invoke,
    openCharacter: id => {
      // Card deletion confirms the saved name, so open with the real record rather than a placeholder title.
      void ctx.characters.get(id).then(value => {
        const character = payload(value);
        if (disposed) return;
        if (typeof character.id === 'string' && typeof character.name === 'string') preview(character as Character); else openProfile(id);
      }).catch(() => { if (!disposed) openProfile(id); });
    },
    startChat, startGroupChat,
  });
  mounts[2].append(myChats.root);
  // Our Home/My Chats browser lives in the hero slot, but also owns the native
  // Chats surface. CSS alone hides its rows without stopping its virtualizer:
  // that controller can still write to Home's shared scroll container. The
  // host readiness seam unmounts it and restores it when we release ownership.
  try {
    // @ts-expect-error SDK 0.6.79 omits this legacy compatibility mount declared by the host's mount-points.ts.
    const nativeChats = ctx.ui.mount('landing_chats');
    nativeChats.setAttribute('data-recent-chats-ready', 'true');
    mounts.push(nativeChats);
    cleanups.push(() => nativeChats.removeAttribute('data-recent-chats-ready'));
  } catch { /* Older hosts keep the existing visual-slot fallback. */ }
  function chooseFilter(nextFilter: string) {
    filter = nextFilter; offset = 0;
    browseTitle.textContent = filter === 'favorites' ? 'Favorites' : 'All Characters';
    for (const [node, value] of [[allButton, 'all'], [favoriteButton, 'favorites']] as const) {
      node.classList.toggle('jb-selected', filter === value); node.setAttribute('aria-pressed', String(filter === value));
    }
    void loadCharacters();
  }
  const favorites = () => {
    const value = readOptionalState<unknown>(ctx, 'characters.favorites', []); const ids = new Set<string>(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);
    for (const [id, added] of favoriteWrites) { if (added) ids.add(id); else ids.delete(id); }
    return [...ids];
  };
  function renderCreator(target: HTMLElement, creator?: CreatorAttribution) {
    target.replaceChildren();
    if (!creator) { target.textContent = 'Creator not recorded'; return; }
    const name = creator.name === 'Creator profile' || creator.name.startsWith('@') ? creator.name : `@${creator.name}`;
    if (!creator.profileUrl) { target.textContent = name; return; }
    const link = el('a', '', name); link.href = creator.profileUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.setAttribute('aria-label', `View creator ${creator.name}`); target.append(link);
  }
  function notePreview(value: string) {
    const text = plain(value.replace(/<\/?(?:p|div|h[1-6]|br|li|ul|ol|blockquote|hr)\b[^>]*>/gi, ' '));
    return text ? text.slice(0, 230) + (text.length > 230 ? '…' : '') : 'No creator’s note.';
  }
  function renderCards(groups: CharacterGroup[], generation = request) {
    disposeCards(); grid.replaceChildren();
    const pending: Array<{ character: Character; node: HTMLElement; creator: HTMLElement }> = [];
    for (const group of groups) {
      const character = group.character;
      const card = el('article', 'jb-card'); card.dataset.characterId = character.id; card.setAttribute('aria-label', character.name);
      card.addEventListener('click', event => { if (!(event.target as Element).closest?.('button,a,input,select,textarea,summary')) preview(character, group.copies); });
      const portrait = button('', () => preview(character, group.copies), 'jb-portrait jb-card-open'); portrait.setAttribute('aria-label', `Read Creator’s Notes for ${character.name}`);
      if (character.image_id) { const img = el('img'); img.src = `/api/v1/images/${encodeURIComponent(character.image_id)}?size=lg`; img.alt = ''; img.loading = 'lazy'; img.addEventListener('error', () => img.remove()); portrait.append(img); }
      portrait.append(el('span', 'jb-avatar-fallback', character.name.slice(0, 1).toUpperCase()));
      portrait.append(el('span', 'jb-card-cta', 'Read Creator’s Notes →'));
      const cardTitle = el('h3', 'jb-card-name'); cardTitle.append(button(character.name, () => preview(character, group.copies), 'jb-card-title'));
      const media = el('div', 'jb-card-media');
      const cardStatus = el('p', 'jb-card-status'); cardStatus.setAttribute('role', 'status');
      const favorite = favoriteControl(character.id, {
        isCurrent: () => generation === request && view === 'browse' && card.isConnected,
        onDispose: cleanup => { cardCleanups.push(cleanup); },
      }, cardStatus, character.name);
      favorite.classList.add('jb-card-favorite'); media.append(portrait, favorite);
      const info = el('div', 'jb-card-info'); const creator = el('p', 'jb-creator'); info.append(creator);
      const cached = notePreviews.get(character.id);
      const freshCache = cached?.revision === character.updated_at ? cached : undefined;
      renderCreator(creator, freshCache?.creator ?? creatorAttribution(character));
      const note = el('p', 'jb-description');
      note.setAttribute('aria-label', 'Creator’s note');
      if (typeof character.creator_notes === 'string') note.textContent = notePreview(character.creator_notes);
      else if (freshCache) note.textContent = freshCache.text;
      else note.textContent = 'Loading creator’s note…';
      if (!freshCache && (typeof character.creator_notes !== 'string' || !creatorAttribution(character)?.profileUrl)) pending.push({ character, node: note, creator });
      info.append(note, cardStatus);
      if (group.copies.length > 1) {
        const copies = button(`${group.copies.length} saved copies`, () => preview(character, group.copies), 'jb-card-copies');
        copies.setAttribute('aria-label', `Choose saved copy of ${character.name}`); info.append(copies);
      }
      const tags = el('div', 'jb-tags'); for (const tag of (character.tags || []).slice(0, 4)) { const pick = button(tag, () => { tagFilter.choose(tag); heading.scrollIntoView?.({ block: 'nearest' }); }, 'jb-card-tag'); pick.setAttribute('aria-label', `Filter by the tag ${tag}`); tags.append(pick); } info.append(tags);
      card.append(cardTitle, media, info); grid.append(card);
    }
    if (!groups.length) {
      const empty = el('div', 'jb-empty'); empty.append(el('h3', '', 'No character cards found'), el('p', '', tagFilter.active ? 'No card has all the tags you chose. Remove one to see more.' : filter === 'favorites' ? 'Character cards you favorite in Lumiverse appear here.' : search.value ? 'Try another name, creator, or description.' : 'Create or import a character card to add it to your library.'), button('Open character library', () => { void invoke({ kind: 'drawer_tab', id: 'characters' }); })); grid.append(empty);
    }
    // Summary DTOs can omit notes and creator provenance. Read only this page,
    // with one bounded pool, and cache both until a revision/library change.
    const current = () => !disposed && generation === request && view === 'browse';
    void Promise.all(Array.from({ length: Math.min(4, pending.length) }, async () => {
      while (current()) {
        const item = pending.shift(); if (!item) return;
        try {
          const value = payload(await ctx.characters.get(item.character.id));
          if (!current()) return;
          if (value.id !== item.character.id) throw new Error('Wrong character');
          const text = notePreview(typeof value.creator_notes === 'string' ? value.creator_notes : item.character.creator_notes ?? '');
          const creator = creatorAttribution(value) ?? creatorAttribution(item.character);
          notePreviews.set(item.character.id, { revision: item.character.updated_at, text, creator });
          if (notePreviews.size > 200) notePreviews.delete(notePreviews.keys().next().value!);
          if (item.node.isConnected) item.node.textContent = text;
          if (item.creator.isConnected) renderCreator(item.creator, creator);
        } catch { if (current() && item.node.isConnected && typeof item.character.creator_notes !== 'string') item.node.textContent = 'Creator’s note unavailable.'; }
      }
    }));
  }
  async function loadCharacters() {
    const generation = ++request; controller?.abort(); controller = new AbortController(); grid.setAttribute('aria-busy', 'true'); status.textContent = '';
    previous.disabled = true; next.disabled = true;
    const params = new URLSearchParams({ limit: '1000', offset: '0', search: search.value.trim(), sort: sort.value, direction: sort.value === 'name' ? 'asc' : 'desc' });
    // Favorites are matched here rather than sent along: a few hundred IDs overflow the server's URL limit.
    const wanted = filter === 'favorites' ? new Set(favorites()) : undefined;
    try {
      if (!tagFilter.loaded) { await tagFilter.ready; if (disposed || generation !== request) return; }
      const indexKey = String(params), key = `${indexKey}|${wanted ? `favorites:${[...wanted].join(',')}` : 'all'}|${tagFilter.key}`;
      if (libraryCache?.key !== key) {
        if (indexCache?.key !== indexKey && (!wanted || wanted.size)) {
          const characters: Character[] = [], ids = new Set<string>(); let read = 0;
          // Group before slicing pages: the same saved card can be imported on
          // opposite sides of a native page boundary. Only summary data is
          // indexed; full definitions are compared for plausible collisions.
          while (true) {
            params.set('offset', String(read));
            const response = await fetch(`/api/v1/characters/summary?${params}`, { credentials: 'same-origin', signal: controller.signal });
            if (!response.ok) throw new Error('Character library unavailable');
            const result = await response.json(); if (disposed || generation !== request) return;
            if (!Array.isArray(result.data)) throw new Error('Invalid character index');
            const rows = result.data.filter((c: Character) => c && typeof c.id === 'string' && typeof c.name === 'string');
            let added = 0;
            for (const character of rows) if (!ids.has(character.id)) { ids.add(character.id); characters.push(character); added++; }
            read += result.data.length;
            const expected = typeof result.total === 'number' && Number.isFinite(result.total) ? result.total : read;
            if (!result.data.length || read >= expected) break;
            if (!added) throw new Error('Character index did not advance');
          }
          indexCache = { key: indexKey, characters }; tagFilter.learn(characters);
        }
        const available = indexCache?.key === indexKey ? indexCache.characters.filter(card => !wanted || wanted.has(card.id)) : [];
        const visible = available.filter(card => !tagFilter.isHidden(card)), characters = visible.filter(card => tagFilter.matches(card));
        const groups = await groupCharacters(characters, id => ctx.characters.get(id), signatures, () => !disposed && generation === request);
        if (disposed || generation !== request) return;
        libraryCache = { key, groups, cardCount: characters.length, hiddenCount: available.length - visible.length };
      }
      total = libraryCache.groups.length;
      if (offset >= total) offset = Math.max(0, Math.floor((total - 1) / pageSize) * pageSize);
      renderCards(libraryCache.groups.slice(offset, offset + pageSize));
      if (disposed || generation !== request) return;
      count.textContent = libraryCache.cardCount === total
        ? `${total} ${filter === 'favorites' ? 'favorite' : 'saved'} character card${total === 1 ? '' : 's'}`
        : `${total} character${total === 1 ? '' : 's'} · ${libraryCache.cardCount} ${filter === 'favorites' ? 'favorite' : 'saved'} cards`;
      if (libraryCache.hiddenCount) count.textContent += ` · ${libraryCache.hiddenCount} hidden by tags`;
      pageLabel.textContent = total ? `${offset + 1}–${Math.min(offset + pageSize, total)} of ${total}` : '0 character cards';
      paging.hidden = total <= pageSize; previous.disabled = offset === 0; next.disabled = offset + pageSize >= total;
    } catch (error) {
      if (disposed || generation !== request || (error as Error).name === 'AbortError') return;
      disposeCards(); grid.replaceChildren(); status.replaceChildren(document.createTextNode('Could not load character cards. '), button('Retry', () => { void loadCharacters(); })); count.textContent = ''; paging.hidden = true;
    } finally { if (!disposed && generation === request) grid.setAttribute('aria-busy', 'false'); }
  }
  let recentRequest = 0;
  async function loadRecent() {
    const generation = ++recentRequest;
    if (!ctx.chats.listRecent) { recentSection.hidden = true; return; }
    try {
      const result = await ctx.chats.listRecent({ limit: 5, offset: 0, sort: 'recent', direction: 'desc' });
      if (disposed || generation !== recentRequest) return;
      recent.replaceChildren(); recentSection.hidden = !result.data.length;
      for (const chat of result.data) {
        const node = button('', () => { void invoke({ kind: 'route', id: '/chat/:chatId' }, { chatId: chat.id }); }, 'jb-recent-card');
        const name = payload(chat.metadata).group === true ? chat.name || 'Group chat' : chat.character_name || chat.name || 'Untitled chat';
        node.append(el('strong', 'jb-recent-name', name));
        const row = el('span', 'jb-recent-body');
        if (chat.character_image_id) { const image = el('img'); image.src = `/api/v1/images/${encodeURIComponent(chat.character_image_id)}?size=sm`; image.alt = ''; image.loading = 'lazy'; row.append(image); }
        else row.append(el('span', 'jb-recent-avatar', name.slice(0, 1)));
        row.append(el('span', 'jb-recent-preview', plain(chat.last_message_preview || '').slice(0, 150) || 'Your conversation is ready to continue.'));
        const count = chat.message_count ?? 0;
        const footer = el('span', 'jb-recent-footer'); footer.append(el('small', '', `${count} ${count === 1 ? 'message' : 'messages'}`), el('span', 'jb-continue', 'Continue'));
        node.append(row, footer); recent.append(node);
      }
    } catch {
      if (disposed || generation !== recentRequest) return;
      const failed = el('p', 'jb-status', 'Could not load your recent chats. '); failed.append(button('Retry', () => { void loadRecent(); }));
      recent.replaceChildren(failed); recentSection.hidden = false;
    }
  }
  function favoriteControl(characterId: string, owner: { isCurrent: () => boolean; onDispose: (cleanup: () => void) => void }, localStatus: HTMLElement, cardName?: string) {
    const toggle = button('Favorite', () => { void save(); });
    let closed = false, busy = false;
    const current = () => !disposed && !closed && owner.isCurrent();
    function render() {
      const added = favorites().includes(characterId); toggle.textContent = cardName ? added ? '♥' : '♡' : added ? 'Favorited' : 'Favorite';
      toggle.setAttribute('aria-pressed', String(added)); toggle.title = added ? 'Remove from favorites' : 'Add to favorites'; toggle.disabled = busy;
      if (cardName) toggle.setAttribute('aria-label', added ? `Remove ${cardName} from favorites` : `Favorite ${cardName}`);
    }
    async function save() {
      if (!current() || busy) return;
      const added = !favorites().includes(characterId); busy = true; render(); localStatus.textContent = 'Saving favorite…';
      const previousWrite = favoriteQueue; let release!: () => void;
      favoriteQueue = new Promise<void>(resolve => { release = resolve; });
      try {
        // A click is a promise to save: re-drawing the gallery or closing the
        // profile removes this control, but must not drop the queued write.
        await previousWrite; if (disposed) return;
        // Re-read the authenticated native preference before merging so unrelated
        // favorites saved from another surface are not replaced by our snapshot.
        const response = await fetch('/api/v1/settings/favorites', { credentials: 'same-origin' });
        if (disposed) return;
        if (!response.ok && response.status !== 404) throw new Error('read');
        const previous: unknown = response.status === 404 ? [] : payload(await response.json()).value;
        if (disposed) return;
        if (!Array.isArray(previous) || previous.some(id => typeof id !== 'string')) throw new Error('invalid favorites');
        const next = added ? [...new Set([...previous, characterId])] : previous.filter(id => id !== characterId);
        if (JSON.stringify(next) !== JSON.stringify(previous)) {
          const saved = await fetch('/api/v1/settings/favorites', { method: 'PUT', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: next }) });
          if (!saved.ok) throw new Error('save');
        }
        if (disposed) return;
        // Only bridge the short gap until SETTINGS_UPDATED refreshes the host's
        // characters.favorites selector. Persistence belongs to Lumiverse.
        favoriteWrites.set(characterId, added);
        if (current()) localStatus.textContent = added ? 'Added to favorites.' : 'Removed from favorites.';
        // Only the Favorites list changes its contents; elsewhere the heart itself shows the result.
        if (view === 'browse' && filter === 'favorites') void loadCharacters(); else favoriteHearts.forEach(update => update());
      } catch { if (current()) localStatus.textContent = 'Could not save this favorite. Please try again.'; else report('Could not save a favorite. Please try again.'); }
      finally { release(); busy = false; if (current()) render(); }
    }
    const stop = subscribeOptionalState(ctx, 'characters.favorites', render);
    favoriteHearts.add(render); owner.onDispose(() => { closed = true; favoriteHearts.delete(render); stop?.(); });
    render(); return toggle;
  }
  function openProfile(characterId: string, name = 'Character profile', copies: Character[] = []) {
    soundCloud.close();
    modal?.dismiss(); modal = ctx.ui.showModal({ title: name, width: 1120, maxHeight: 1000 });
    const current = modal; current.root.classList.add('jb-preview', 'jb-profile-window'); manageDialog(current, name);
    const actions = el('div', 'jb-preview-actions'); const localStatus = el('p', 'jb-status'); localStatus.setAttribute('role', 'status');
    const canStartChat = ctx.host.surfaces?.list(['entity_action']).some(s => s.id === 'character_chat' && s.invocable !== false) ?? false;
    const chat = button('Start new chat', () => {
      if (!canStartChat || chat.disabled) return;
      chat.disabled = true;
      void startChat(characterId).then(ok => {
        if (disposed || modal !== current) return;
        chat.disabled = false; if (ok) current.dismiss(); else localStatus.textContent = 'Enable the extension’s Chats permission in Extensions to start chats here.';
      });
    }, 'jb-button jb-primary');
    chat.disabled = !canStartChat;
    if (!canStartChat) localStatus.textContent = 'Starting a chat needs the extension’s Chats permission. You can still read and favorite this card.';
    const editForm = button('Edit card', () => {
      editForm.disabled = true; localStatus.textContent = '';
      // Read the card again so the form never starts from an older version.
      void ctx.characters.get(characterId).then(value => {
        if (disposed || modal !== current) return;
        const character = payload(value); if (character.id !== characterId || typeof character.name !== 'string') throw new Error('Wrong character');
        current.dismiss(); characterCreate.edit(character, () => {
          // The name may be new, and an edited copy no longer belongs with its identical siblings.
          void ctx.characters.get(characterId).then(saved => { const card = payload(saved); if (!disposed && typeof card.id === 'string' && typeof card.name === 'string') preview(card as Character); }).catch(() => { if (!disposed) report('Your changes are saved. Open the card again to see them.'); });
        });
      }).catch(() => { if (!disposed && modal === current) { editForm.disabled = false; localStatus.textContent = 'Could not read this card to edit it. Please try again.'; } });
    });
    const prompt = button('Character prompt', () => { if (settingsWindow.busy()) return; current.dismiss(); openPrompt('prompt', { id: characterId, name }); });
    prompt.title = 'Set one prompt for every chat with this character';
    const edit = button('Full editor', () => {
      edit.disabled = true;
      void allowed('characters', 'Edit the character card you opened.').then(async granted => {
        if (disposed || modal !== current) return;
        const ok = granted && await invoke({ kind: 'modal', id: 'character_editor' }, { id: characterId });
        if (disposed || modal !== current) return;
        edit.disabled = false;
        if (ok) current.dismiss();
        else localStatus.textContent = granted ? 'Could not open the character editor. Your profile is still available here.' : 'Enable the extension’s Characters permission in Extensions to edit cards here.';
      });
    });
    edit.disabled = !ctx.host.surfaces?.list(['modal']).some(s => s.id === 'character_editor' && s.invocable !== false);
    actions.append(favoriteControl(characterId, { isCurrent: () => modal === current, onDispose: cleanup => { current.onDismiss(cleanup); } }, localStatus), editForm, edit, prompt);
    edit.title = 'Open Lumiverse’s own editor with every field';
    const removal = el('div', 'jb-profile-removal');
    const stopRemoval = mountCharacterDelete(ctx, removal, { id: characterId, name }, () => {
      dropLibrary(); signatures.delete(characterId); notePreviews.delete(characterId);
      if (modal === current) current.dismiss();
      if (!disposed) { void loadCharacters(); void loadRecent(); }
    }, actions);
    current.onDismiss(stopRemoval);
    if (copies.length > 1) {
      const picker = el('div', 'jb-profile-copies'); const label = el('label', '', 'Saved copy');
      const select = el('select', 'jb-profile-copy-select'); select.setAttribute('aria-label', 'Saved copy');
      for (const [index, copy] of copies.entries()) {
        const saved = typeof copy.created_at === 'number' ? new Date(copy.created_at * 1000) : undefined;
        const when = saved && Number.isFinite(saved.getTime()) ? ` · ${saved.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : '';
        const option = el('option', '', `Copy ${index + 1}${when}`); option.value = copy.id; select.append(option);
      }
      select.value = characterId;
      select.addEventListener('change', () => { const copy = copies.find(copy => copy.id === select.value); if (copy && !disposed && modal === current) openProfile(copy.id, copy.name, copies); });
      label.append(select); picker.append(label, el('p', '', 'Choose a saved copy to read or use. Each keeps its own chats, favorites and lorebook links.'), button('Clean up copies', () => { current.dismiss(); openCleanup(copies); }, 'jb-text-button jb-profile-cleanup')); current.root.append(picker);
    }
    const body = el('div', 'jb-preview-body'); const chatActions = el('div', 'jb-profile-chat-actions');
    chatActions.append(el('p', 'jb-profile-chat-caption', 'Start a conversation'), chat);
    const history = el('div', 'jb-profile-history'); chatActions.append(history);
    const stopHistory = mountProfileChats(ctx, history, characterId, { openChat: async chatId => {
      if (disposed || modal !== current) return false;
      const ok = await invoke({ kind: 'route', id: '/chat/:chatId' }, { chatId });
      if (ok && !disposed && modal === current) current.dismiss();
      return ok;
    } });
    const controls = el('div', 'jb-profile-controls'); controls.append(chatActions, actions, removal, localStatus);
    current.root.append(body);
    const cleanup = mountCharacterProfile(ctx, body, characterId, { controls });
    current.onDismiss(() => { stopHistory(); cleanup(); if (modal === current) modal = undefined; });
  }
  let cleanupWindow: SpindleModalHandle | undefined;
  function openCleanup(copies: Character[]) {
    cleanupWindow?.dismiss();
    const opened = openCopyCleanup(ctx, { copies, isFavorite: id => favorites().includes(id), onDeleted: id => {
      dropLibrary(); signatures.delete(id); notePreviews.delete(id);
      if (!disposed) { void loadCharacters(); void loadRecent(); }
    } });
    cleanupWindow = opened; opened.onDismiss(() => { if (cleanupWindow === opened) cleanupWindow = undefined; });
  }
  function preview(character: Character, copies?: Character[]) {
    openProfile(character.id, character.name, copies);
  }
  search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { offset = 0; void loadCharacters(); }, 200); });
  sort.addEventListener('change', () => { offset = 0; void loadCharacters(); });
  if (ctx.events?.on) {
    for (const event of ['CHARACTER_CREATED', 'CHARACTER_EDITED', 'CHARACTER_DELETED', 'CHARACTER_LIBRARY_CHANGED', 'CHARACTER_AVATAR_CHANGED', 'jar_bridge:imported'] as const) {
      cleanups.push(ctx.events.on(event, () => {
        notePreviews.clear(); dropLibrary(); signatures.clear(); request++; controller?.abort();
        // New cards sort first, so show them; edits and deletions keep the person's page.
        if (event === 'CHARACTER_CREATED' || event === 'jar_bridge:imported') offset = 0;
        clearTimeout(libraryRefreshTimer);
        libraryRefreshTimer = setTimeout(() => { if (!disposed) { if (view === 'browse') void loadCharacters(); else myChats.refresh(); } }, 300);
      }));
    }
  }
  // A chat can pin its own connection or model; the active-chat selector does not report that.
  let connectionTimer: ReturnType<typeof setTimeout> | undefined;
  if (ctx.events?.on) cleanups.push(ctx.events.on('CHAT_CHANGED', event => {
    const change = payload(event), id = change.chatId ?? payload(change.chat).id;
    if (!id || id !== ctx.getActiveChat()?.chatId) return;
    clearTimeout(connectionTimer); connectionTimer = setTimeout(() => { if (!disposed) void refreshConnection(); }, 300);
  }), () => clearTimeout(connectionTimer));
  cleanups.push(subscribeOptionalState(ctx, 'characters.favorites', () => { favoriteWrites.clear(); if (view === 'browse') void loadCharacters(); }));
  cleanups.push(subscribeOptionalState(ctx, 'chat.active', () => { void refreshChatHeader(); void refreshConnection(); }), subscribeOptionalState(ctx, 'connections.active', () => { void refreshConnection(); }));
  let lastPath = location.pathname, lastHome = lastPath === '/';
  const routeTimer = setInterval(() => {
    if (location.pathname !== lastPath) { settingsWindow.syncRoute(); if (!location.pathname.startsWith('/chat/')) soundCloud.close(); lastPath = location.pathname; }
    const atHome = location.pathname === '/';
    if (atHome && !lastHome) {
      if (view === 'chats') myChats.activate();
      else { homeBanner.activate(); void loadRecent(); void loadCharacters(); }
    } else if (!atHome && lastHome) { myChats.deactivate(); homeBanner.deactivate(); }
    lastHome = atHome;
  }, 500);
  const welcome = createWelcome(ctx, {
    openHome: async () => {
      if (location.pathname !== '/' && !await invoke({ kind: 'route', id: '/' })) return false;
      setView('browse', false); return true;
    },
    openGlossary: () => { openGlossaryWindow(); return !!glossaryWindow; },
  });
  cleanups.push(() => welcome.destroy());
  setView('browse', false);
  void refreshChatHeader(); refreshConnection();
  void welcome.maybeOpen();
  try { if (consumePersonaSetupHandoff(window.sessionStorage)) void invoke({ kind: 'drawer_tab', id: 'personas' }); }
  catch { /* Storage can be unavailable; ordinary setup still works. */ }
  return () => {
    disposed = true; clearTimeout(toastTimer); toast?.remove(); request++; recentRequest++; titleRequest++; connectionRequest++; tutorialRequest++; notePreviews.clear(); signatures.clear(); dropLibrary(); controller?.abort(); clearTimeout(searchTimer); clearTimeout(libraryRefreshTimer); clearInterval(routeTimer); modal?.dismiss(); cleanupWindow?.dismiss(); glossaryWindow?.dismiss(); createChoice?.dismiss(); waysWindow?.dismiss(); tutorialWindow?.destroy(); cardSetup.destroy(); characterCreate.destroy(); personaCreate.destroy(); customize.destroy(); soundCloud.destroy(); myChats.destroy(); homeBanner.destroy(); cardImport.destroy(); memory.destroy(); promptSettings.destroy(); settingsWindow.destroy();
    cleanups.reverse().forEach(cleanup => cleanup()); mounts.forEach(root => root.replaceChildren());
    if (oldView === null) document.documentElement.removeAttribute('data-janitor-bridge-view'); else document.documentElement.setAttribute('data-janitor-bridge-view', oldView);
    chatTools.destroy();
  };
}
