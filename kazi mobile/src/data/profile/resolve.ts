import type { PersonName } from './types';

function key(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * The person a name refers to, but only when exactly one person has it. Stage moves store the mover's name rather than an
 * id, so two people with the same name must stay plain text rather than opening the wrong profile.
 */
export function resolvePersonId(name: string, people: PersonName[] | undefined): string | null {
  const wanted = key(name);
  if (!wanted || !people) return null;
  const matches = people.filter((p) => key(p.name) === wanted);
  return matches.length === 1 ? matches[0].id : null;
}

/** Two-letter initials for a name, the way the avatars elsewhere in the app read. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
