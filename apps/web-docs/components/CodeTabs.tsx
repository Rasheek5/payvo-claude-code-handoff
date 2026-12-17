'use client';

import { useEffect, useId, useState } from 'react';

export interface CodeTab {
  label: string;
  code: string;
  /** Highlighted on the server by shiki: escaped, from our own snippets only. */
  html: string;
}

/** Tabs remember the reader's language across the page (all tab sets switch together). */
const LANG_EVENT = 'payvo-docs:lang';

export function CodeTabs({ tabs, single = false }: { tabs: CodeTab[]; single?: boolean }) {
  const id = useId();
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState(false);
  const tab = tabs[active] ?? tabs[0]!;

  // Picking Python in one block picks it in every block on the page.
  useSyncLanguage(tabs, setActive, single);

  const choose = (i: number) => {
    setActive(i);
    window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: tabs[i]!.label }));
  };

  const copy = async () => {
    await navigator.clipboard.writeText(tab.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="code">
      <div className="code-head">
        {single ? (
          <span className="title">{tab.label}</span>
        ) : (
          <div role="tablist" aria-label="Language">
            {tabs.map((t, i) => (
              <button
                key={t.label}
                type="button"
                role="tab"
                id={`${id}-tab-${i}`}
                aria-selected={i === active}
                aria-controls={`${id}-panel`}
                className="code-tab"
                onClick={() => choose(i)}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        <button type="button" className="code-copy" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div
        id={`${id}-panel`}
        role={single ? undefined : 'tabpanel'}
        aria-labelledby={single ? undefined : `${id}-tab-${active}`}
        dangerouslySetInnerHTML={{ __html: tab.html }}
      />
    </div>
  );
}

function useSyncLanguage(tabs: CodeTab[], setActive: (i: number) => void, off: boolean) {
  useEffect(() => {
    if (off) return;
    const onLang = (e: Event) => {
      const i = tabs.findIndex((t) => t.label === (e as CustomEvent<string>).detail);
      if (i >= 0) setActive(i);
    };
    window.addEventListener(LANG_EVENT, onLang);
    return () => window.removeEventListener(LANG_EVENT, onLang);
  }, [tabs, setActive, off]);
}
