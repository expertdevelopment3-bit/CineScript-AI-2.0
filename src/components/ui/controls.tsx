import * as React from 'react';
import { cn } from '../../lib/utils';

export const Panel = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('rounded-lg border border-[#262a31] bg-[#121417]', className)}
      {...props}
    />
  )
);
Panel.displayName = 'Panel';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      className={cn(
        'flex h-9 w-full rounded-md border border-[#2b3038] bg-[#0f1114] px-3 py-2 text-sm text-[#f1f2f4] placeholder:text-[#626975] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#c81e37] disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      ref={ref}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    className={cn(
      'flex min-h-[84px] w-full rounded-md border border-[#2b3038] bg-[#0f1114] px-3 py-2 text-sm text-[#f1f2f4] placeholder:text-[#626975] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#c81e37] disabled:cursor-not-allowed disabled:opacity-50',
      className
    )}
    ref={ref}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export const NativeSelect = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'flex h-9 w-full rounded-md border border-[#2b3038] bg-[#0f1114] px-3 py-1.5 text-sm text-[#f1f2f4] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#c81e37] disabled:cursor-not-allowed disabled:opacity-50',
      className
    )}
    {...props}
  >
    {children}
  </select>
));
NativeSelect.displayName = 'NativeSelect';

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('text-xs font-medium text-[#b3b8c2] block mb-1.5', className)}
      {...props}
    />
  );
}
