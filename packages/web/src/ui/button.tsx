import type { ButtonHTMLAttributes } from 'react';

export function Button({ variant, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'ghost' }) {
  return <button {...p} className={`wg-btn${variant ? ` wg-btn--${variant}` : ''} ${className}`.trim()} />;
}
