import type { ReactNode } from "react";

// A form's field: its name, the control and the control's error, which `<id>-note` names.
export function FormField({ id, label, error = null, children }: { id: string; label: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="form-field">
      <label className="form-field-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {error && (
        <span className="form-field-error" id={`${id}-note`} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function TextInput({ id, value, max, onChange, type = "text", invalid = false }: { id: string; value: string | undefined; max: number; onChange: (v: string) => void; type?: "text" | "email"; invalid?: boolean }) {
  return <input id={id} className="field field-block" type={type} value={value ?? ""} maxLength={max} spellCheck={false} autoComplete="off" aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-note` : undefined} onChange={(e) => onChange(e.target.value)} />;
}

// A transparent native select sits on top, so focus, keys and the dropdown stay native.
export function Select<T extends string>({ id, value, options, onChange, invalid = false }: { id: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; invalid?: boolean }) {
  const label = options.find(([v]) => v === value)?.[1] ?? "";
  return (
    <span className="field field-block field-select" data-invalid={invalid || undefined}>
      <span className="field-select-value" aria-hidden="true">
        <span className="field-select-label">{label}</span>
        <span>▾</span>
      </span>
      <select id={id} value={value} aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-note` : undefined} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </span>
  );
}
