import { Fragment, type ReactNode } from "react";

/**
 * Texte traduit contenant des balises : `rich("Lisez les <terms>CGU</terms>.", { terms: (c) => <Link>{c}</Link> })`.
 * Les balises sont celles du dictionnaire (pas de HTML) ; une balise inconnue est rendue telle quelle.
 */
export function rich(text: string, tags: Record<string, (chunk: ReactNode) => ReactNode>): ReactNode {
  const parts: ReactNode[] = [];
  const pattern = /<(\w+)>(.*?)<\/\1>/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const render = tags[match[1]];
    parts.push(<Fragment key={match.index}>{render ? render(match[2]) : match[0]}</Fragment>);
    last = pattern.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
