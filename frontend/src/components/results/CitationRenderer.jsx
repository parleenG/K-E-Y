import React from 'react';

export function CitationRenderer({ content, citations = [] }) {
  return (
    <div className="prose prose-slate max-w-none text-slate-700">
      <div className="whitespace-pre-wrap">{content}</div>
      {citations.length > 0 && (
        <div className="mt-6 border-t border-slate-200 pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Sources</h4>
          <ul className="space-y-1">
            {citations.map((cite, idx) => (
              <li key={idx} className="text-xs flex items-center space-x-2">
                <span className="bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">[{idx + 1}]</span>
                <a href={cite.url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline truncate">
                  {cite.title || cite.url}
                </a>
                <span className="text-slate-400">({new URL(cite.url).hostname})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
