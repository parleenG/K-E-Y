import React, { useId, useState } from 'react';

function getUrlHostname(cite) {
  const url = typeof cite?.url === 'string' ? cite.url : '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.hostname
      : url.replace(/^key:\/\//i, 'KEY:') || 'Source details';
  } catch {
    return url.replace(/^key:\/\//i, 'KEY:') || 'Source details';
  }
}

function CitationSource({ cite, index }) {
  const [isOpen, setIsOpen] = useState(false);
  const sourceId = useId();
  const url = typeof cite?.url === 'string' ? cite.url : '';
  const safeExternalUrl = /^https?:\/\//i.test(url);
  const label = cite?.title || url || `Source ${index + 1}`;
  const details = [cite?.source, cite?.id ? `ID: ${cite.id}` : null].filter(Boolean);

  return (
    <span className="relative inline-flex min-w-0 items-center gap-2">
      {safeExternalUrl ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="max-w-full truncate text-blue-600 hover:underline">
          {label}
        </a>
      ) : (
        <span className="max-w-full truncate text-slate-700">{label}</span>
      )}
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={sourceId}
        aria-label={`${isOpen ? 'Hide' : 'Show'} source details for ${label}`}
        onClick={() => setIsOpen((open) => !open)}
        className="shrink-0 rounded px-1 text-blue-700 underline decoration-dotted underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        Details
      </button>
      {isOpen && (
        <span id={sourceId} role="region" aria-label={`Source details for ${label}`} className="absolute left-0 top-full z-10 mt-2 block w-64 max-w-[calc(100vw-2rem)] break-words rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-lg">
          <span className="block font-medium text-slate-900">{label}</span>
          {details.map((detail) => <span key={detail} className="mt-1 block">{detail}</span>)}
          {url && <span className="mt-2 block border-t border-slate-100 pt-2 text-slate-500">Reference: {url.replace(/^key:\/\//i, 'KEY:')}</span>}
          {!url && details.length === 0 && <span className="mt-1 block">Source information unavailable.</span>}
        </span>
      )}
    </span>
  );
}

export function CitationRenderer({ content, citations = [] }) {
  return (
    <div className="prose prose-slate max-w-none text-slate-700">
      <div className="whitespace-pre-wrap">{content}</div>
      {citations.length > 0 && (
        <div className="mt-6 border-t border-slate-200 pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Sources</h4>
          <ul className="space-y-1">
            {citations.map((cite, idx) => (
              <li key={`${cite?.url || 'source'}-${cite?.id || idx}`} className="relative flex min-w-0 items-center gap-2 text-xs">
                <span className="bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">[{idx + 1}]</span>
                <CitationSource cite={cite} index={idx} />
                <span className="min-w-0 truncate text-slate-400">({getUrlHostname(cite)})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
