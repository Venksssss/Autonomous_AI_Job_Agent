import { useState, type KeyboardEvent } from 'react';
import { Icon } from '../Icon';

export function TagInput({
  id,
  label,
  help,
  values,
  onChange,
  placeholder = 'Type and press Enter',
}: {
  id: string;
  label: string;
  help?: string;
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState('');

  const commit = (raw: string) => {
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...values];
    for (const p of parts) if (!next.some((v) => v.toLowerCase() === p.toLowerCase())) next.push(p);
    if (next.length !== values.length) onChange(next);
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commit(text);
    } else if (e.key === 'Backspace' && text === '' && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };

  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface p-1.5 transition focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/30">
        {values.map((v) => (
          <span key={v} className="chip border-brand/30 bg-brand/10 text-brand">
            {v}
            <button
              type="button"
              aria-label={`Remove ${v}`}
              className="hover:text-bad"
              onClick={() => onChange(values.filter((x) => x !== v))}
            >
              <Icon name="x" size={11} />
            </button>
          </span>
        ))}
        <input
          id={id}
          className="min-w-[8rem] flex-1 bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-mute/70"
          value={text}
          placeholder={values.length === 0 ? placeholder : ''}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => commit(text)}
        />
      </div>
      {help && <p className="mt-1 text-xs text-mute">{help}</p>}
    </div>
  );
}
