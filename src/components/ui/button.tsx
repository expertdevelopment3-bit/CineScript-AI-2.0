import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-md text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c81e37] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0c0e] disabled:pointer-events-none disabled:opacity-45 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-[#c81e37] text-white hover:bg-[#e12d48]',
        secondary: 'bg-[#1e2126] text-[#f1f2f4] border border-[#2c313a] hover:bg-[#272b32]',
        outline: 'border border-[#2e333c] bg-transparent text-[#d4d7dc] hover:bg-[#1a1d22] hover:text-white',
        ghost: 'text-[#a0a6b0] hover:bg-[#1a1d22] hover:text-[#f1f2f4]',
        destructive: 'bg-[#3b151c] text-[#fda4af] border border-[#6e2130] hover:bg-[#4e1b24]',
        subtle: 'bg-[#2b1318] text-[#fecdd3] border border-[#591c27] hover:bg-[#38181f]',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 px-3 py-1.5',
        lg: 'h-10 px-5 py-2.5 text-sm',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
