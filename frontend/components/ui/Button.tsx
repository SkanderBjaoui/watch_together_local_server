import type { ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const styles: Record<Variant, string> = {
  primary: 'bg-beam text-beam-ink hover:brightness-110',
  secondary: 'bg-raised text-screen ring-1 ring-line hover:bg-line',
  ghost: 'text-muted hover:bg-raised hover:text-screen',
  danger: 'bg-danger text-night hover:brightness-110',
};

export function buttonClass(variant: Variant = 'primary', className = '') {
  return `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition disabled:opacity-50 ${styles[variant]} ${className}`;
}

export function Button({
  variant = 'primary',
  busy = false,
  className = '',
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button type={type} className={buttonClass(variant, className)} disabled={disabled || busy} {...props}>
      {busy && <Loader2 aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}
