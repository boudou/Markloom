// Typing aids both editors share (#12): which brackets close as you type, which curly quote a
// typed straight quote becomes, and which emoji a typed `:name` offers (#286). No editor imports,
// so CodeMirror and Milkdown read the same rules.

/** Brackets that get their closer as you type. Quotes and backticks never do (see #12). */
export const PAIRS = { '(': ')', '[': ']', '{': '}' } as const;

export type Opener = keyof typeof PAIRS;

/** A bracket is only paired when the next character is whitespace, the end, or one of these */
export const PAIR_BEFORE = ')]}:;>';

const OPENS_QUOTE = /(?:^|[\s{[(<'"‘“])$/;

// `:` and a name, where a quote would open: so `10:30`, `http://` and `a:b` never offer emoji
const EMOJI_TRIGGER = /(?:^|[\s{[(<'"‘“])(:[a-z][a-z0-9_]*)$/i;

// Inside a link destination or its title: `[a](b "t`
const IN_LINK_DESTINATION = /\]\([^)]*$/;

export function isOpener(text: string): text is Opener {
  return text === '(' || text === '[' || text === '{';
}

/** Whether a bracket may be paired in front of `next` ('' is the end of the line or block) */
export function pairsBefore(next: string): boolean {
  return next === '' || /\s/.test(next) || PAIR_BEFORE.includes(next);
}

// Occurrences of `char` not escaped with a backslash
function unescapedCount(text: string, char: string): number {
  let count = 0;

  for (let at = 0; at < text.length; at++) {
    if (text[at] === '\\') at++;
    else if (text[at] === char) count++;
  }

  return count;
}

// An odd number of backticks or `$` means the cursor is in inline code or math that isn't closed
// yet, which neither parser sees as such; a link destination is never prose either
function inOpenLiteral(before: string): boolean {
  if (unescapedCount(before, '`') % 2 === 1) return true;

  if (unescapedCount(before, '$') % 2 === 1) return true;

  return IN_LINK_DESTINATION.test(before);
}

/**
 * The curly quote to write for a typed `quote`, or null to keep it straight. `before` is the
 * line's (or textblock's) text before the cursor.
 */
export function curlyQuote(before: string, quote: '"' | "'"): string | null {
  if (inOpenLiteral(before)) return null;

  const opens = OPENS_QUOTE.test(before);

  if (quote === '"') return opens ? '“' : '”';

  return opens ? '‘' : '’';
}

/** The straight quote a curly one was typed as, or null for any other character */
export function straightQuote(char: string): '"' | "'" | null {
  if (char === '“' || char === '”') return '"';

  if (char === '‘' || char === '’') return "'";

  return null;
}

/** Options the emoji picker lists at most */
export const EMOJI_LIMIT = 10;

export interface EmojiMatch {
  name: string;
  emoji: string;
}

type EmojiList = readonly (readonly [name: string, emoji: string])[];

/** The typed `:name` (colon included) ending `before`, or null when it offers no emoji */
export function emojiQuery(before: string): string | null {
  const match = EMOJI_TRIGGER.exec(before);

  if (match === null || inOpenLiteral(before)) return null;

  return match[1];
}

// One fetch of the list, however fast the typing; a failed one (offline, missing chunk) is retried
let shortcodes: Promise<EmojiList> | null = null;

/** The shortcode list, fetched on first use so it stays out of the startup chunk */
export function loadEmojiShortcodes(): Promise<EmojiList> {
  shortcodes ??= import('./emojiShortcodes').then(
    (module) => module.EMOJI_SHORTCODES,
    (error: Error) => {
      shortcodes = null;

      throw error;
    },
  );

  return shortcodes;
}

/**
 * Emoji whose names match `name` (typed without the colon, any case): the exact name first, then
 * names starting with it, then names with a later `_` word starting with it, each in list order.
 * Both editors list these, so they show the same options in the same order.
 */
export function matchEmoji(list: EmojiList, name: string, limit = EMOJI_LIMIT): EmojiMatch[] {
  const query = name.toLowerCase();
  const exact: EmojiMatch[] = [];
  const prefix: EmojiMatch[] = [];
  const word: EmojiMatch[] = [];

  for (const [candidate, emoji] of list) {
    if (candidate === query) exact.push({ name: candidate, emoji });
    else if (candidate.startsWith(query)) prefix.push({ name: candidate, emoji });
    else if (candidate.includes('_' + query)) word.push({ name: candidate, emoji });
  }

  return [...exact, ...prefix, ...word].slice(0, limit);
}
