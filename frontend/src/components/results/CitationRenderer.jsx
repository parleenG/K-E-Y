import React, { useId, useState } from 'react';

function parseCitationUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;

  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed;
  } catch {
    return null;
  }
}

function getCitationLabel(cite, parsedUrl) {
  if (cite.title) return cite.title;
  if (cite.source) return cite.source;
  if (parsedUrl) return parsedUrl.hostname;
  if (typeof cite.url === 'string' && cite.url.startsWith('key://')) {
    return cite.url.replace(/^key:\/\//, 'KEY:');
  }
  return 'Source details';
}

function CitationSource({ citation, index }) {
  const [isOpen, setIsOpen] = useState(false);
  const popoverId = useId();
  const cite = citation && typeof citation === 'object' ? citation : {};
  const parsedUrl = parseCitationUrl(cite.url);
  const label = getCitationLabel(cite, parsedUrl);
  const isInternalReference =
    typeof cite.url === 'string' && cite.url.startsWith('key://');
  const referenceText = typeof cite.url === 'string' && cite.url.trim()
    ? (isInternalReference ? cite.url.replace(/^key:\/\//, 'KEY:') : cite.url)
    : 'Reference unavailable';

  return (
    <li className="flex min-w-0 items-start gap-2 text-xs">
      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600">
        [{index + 1}]
      </span>
      <div className="relative min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {parsedUrl ? (
            <a
              href={parsedUrl.href}
              target="_blank"
              rel="noopener noreferrer"
              className="max-w-full break-all text-blue-700 underline-offset-2 hover:underline focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              {label}
            </a>
          ) : (
            <span className="break-all font-medium text-slate-700">{label}</span>
          )}
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={popoverId}
            aria-label={`Show details for source ${index + 1}`}
            onClick={() => setIsOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setIsOpen(false);
            }}
            className="shrink-0 rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            {isOpen ? 'Hide details' : 'Details'}
          </button>
        </div>

        {isOpen && (
          <div
            id={popoverId}
            role="region"
            aria-label={`Details for source ${index + 1}`}
            className="mt-2 w-full max-w-sm rounded-lg border border-slate-200 bg-white p-3 text-left shadow-lg"
          >
            {cite.title && (
              <p className="break-words text-xs font-semibold text-slate-800">{cite.title}</p>
            )}
            {cite.source && (
              <p className="mt-1 break-words text-xs text-slate-600">Source: {cite.source}</p>
            )}
            {cite.id != null && cite.id !== '' && (
              <p className="mt-1 break-all text-xs text-slate-600">ID: {String(cite.id)}</p>
            )}
            {cite.excerpt && (
              <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-600">
                {cite.excerpt}
              </p>
            )}
            <p className="mt-2 break-all border-t border-slate-100 pt-2 text-[11px] text-slate-500">
              {isInternalReference ? 'Internal KEY reference' : parsedUrl ? 'External source URL' : 'Source reference'}
              {' · '}{referenceText}
            </p>
            {!cite.title && !cite.source && cite.id == null && !cite.excerpt && !cite.url && (
              <p className="text-xs text-slate-500">No additional source information is available.</p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export function CitationRenderer({ content = '', citations = [] }) {
  const safeCitations = Array.isArray(citations) ? citations : [];

  return (
    <section className="prose prose-slate max-w-none text-slate-700" aria-label="Result and evidence">
      <div className="whitespace-pre-wrap">{content}</div>
      {safeCitations.length > 0 && (
        <div className="mt-6 border-t border-slate-200 pt-4">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Sources
          </h4>
          <ul className="space-y-2">
            {safeCitations.map((citation, index) => (
              <CitationSource
                key={citation?.id ?? citation?.url ?? `citation-${index}`}
                citation={citation}
                index={index}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
