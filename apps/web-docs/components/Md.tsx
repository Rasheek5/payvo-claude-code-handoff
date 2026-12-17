import { Fragment } from 'react';

/**
 * Inline `code` in short reference strings (field notes, error cases). Deliberately tiny: no
 * HTML, no links, so the strings can't inject anything.
 */
export function Md({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/g).map((part, i) =>
        part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : <Fragment key={i}>{part}</Fragment>,
      )}
    </>
  );
}
