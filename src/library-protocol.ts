import type { CharacterCreateDTO, CharacterDTO, CharacterUpdateDTO, PersonaDTO } from 'lumiverse-spindle-types';

export type LibrarySave =
  | { operation: 'character.create'; input: CharacterCreateDTO }
  /** Only the changed fields. The host refuses when the card was changed since it was opened. */
  | { operation: 'character.update'; characterId: string; expectedUpdatedAt: number; input: CharacterUpdateDTO }
  | { operation: 'persona.create'; input: { name: string; description: string } }
  | { operation: 'portrait.save'; characterId: string; uploadId: string; mimeType: string }
  | { operation: 'soundtrack.save'; characterId: string; track: string | null };
export type LibraryResult = CharacterDTO | PersonaDTO;
export const libraryChannel = 'janitor_bridge:library';
export type LibraryFailure = 'rejected' | 'unavailable' | 'conflict' | 'unknown';
// Preserve the existing creator limit, including its original framing headroom.
export const portraitLimit = 10 * 1024 * 1024 - 64 * 1024;
