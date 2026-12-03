import type { InputHTMLAttributes } from 'react';

export function Field({ label, id, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...p} />
    </div>
  );
}
