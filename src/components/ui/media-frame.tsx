import { useState } from 'react';
import { Film } from 'lucide-react';
import { cn } from '../../lib/utils';

interface SafeMediaFrameProps {
  src?: string;
  alt: string;
  aspectClass?: string;
  className?: string;
  fallbackLabel?: string;
  children?: React.ReactNode;
}

export function SafeMediaFrame({
  src,
  alt,
  aspectClass = 'aspect-video',
  className,
  fallbackLabel,
  children,
}: SafeMediaFrameProps) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-[#17191d] border border-[#262a31]',
        aspectClass,
        className
      )}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          className={cn(
            'flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#1b1e24] via-[#131519] to-[#231418] text-center',
            fallbackLabel && fallbackLabel.length <= 3 ? 'p-1' : 'gap-2 p-4'
          )}
        >
          {fallbackLabel && fallbackLabel.length <= 3 ? (
            <span className="font-[family-name:var(--font-display)] text-sm font-semibold tracking-wide text-[#c7ccd4] uppercase">
              {fallbackLabel}
            </span>
          ) : (
            <>
              <Film className="h-5 w-5 text-[#6e7580]" aria-hidden="true" />
              <span className="text-xs font-medium text-[#8f96a3] line-clamp-2">
                {fallbackLabel || alt}
              </span>
            </>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

/** Quiet unboxed status text with semantic icon/color — adheres strictly to Zero-Pill discipline. */
export function StatusText({
  tone,
  label,
  className,
}: {
  tone: 'nominal' | 'warning' | 'danger' | 'neutral' | 'crimson';
  label: string;
  className?: string;
}) {
  const colorClass =
    tone === 'nominal'
      ? 'text-[#4ade80]'
      : tone === 'warning'
      ? 'text-[#fbbf24]'
      : tone === 'danger'
      ? 'text-[#fb7185]'
      : tone === 'crimson'
      ? 'text-[#fda4af]'
      : 'text-[#a0a6b0]';

  return (
    <span className={cn('text-xs font-medium whitespace-nowrap', colorClass, className)}>
      {label}
    </span>
  );
}
