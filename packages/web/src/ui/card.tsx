import type { HTMLAttributes } from 'react';

export function Card({ className = '', ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={`wg-card ${className}`.trim()} />;
}
