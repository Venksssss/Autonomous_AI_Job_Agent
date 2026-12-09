import { RANGES, type Draft } from '../../lib/settingsDraft';

export function NumberField({
  name,
  label,
  help,
  value,
  error,
  step,
  onChange,
}: {
  name: keyof typeof RANGES;
  label: string;
  help?: string;
  value: string;
  error?: string;
  step?: string;
  onChange: (key: keyof Draft, v: string) => void;
}) {
  const [min, max] = RANGES[name];
  return (
    <div>
      <label className="label" htmlFor={`s-${name}`}>
        {label}
      </label>
      <input
        id={`s-${name}`}
        className={`input ${error ? 'input-invalid' : ''}`}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-invalid={!!error}
        aria-describedby={`s-${name}-help`}
        onChange={(e) => onChange(name, e.target.value)}
      />
      <p id={`s-${name}-help`} className={`mt-1 text-xs ${error ? 'text-bad' : 'text-mute'}`}>
        {error ?? help ?? `${min}–${max}`}
      </p>
    </div>
  );
}
