// Table cell refresh rules (kept apart from the DOM code so they can be tested)

/**
 * Whether a table cell input should be set to `text`. `shown` is what the input currently shows
 * (undefined for an input that was just built); `focused` is true while the user is typing in it.
 */
export function shouldWriteCell(shown: string | undefined, text: string, focused: boolean): boolean {
  if (shown === text) return false;
  // a focused input holds what the user is typing; a new one holds nothing yet and must be filled
  return !focused || shown === undefined;
}
