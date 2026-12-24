'use client';

import * as React from 'react';
import { AlertDialog as AlertDialogPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';
import { buttonVariants } from './button';
import { scrim } from './overlay';

/**
 * «Аврора»'s confirm dialog — a drop-in replacement for
 * `components/ui/alert-dialog`, which is the most-used component in this app
 * after the button itself (21 imports).
 *
 * Three changes, and they are the same three as `Popover`, because a
 * dialog is a card that happens to float:
 *
 * - **`bg-card`, not `bg-background`.** The page ground is not a surface; a
 *   dialog painted in it is a hole in the middle of the screen rather than
 *   something lying on top.
 * - **`shadow-float`, not `shadow-lg`.** A dialog opens over cards, and a
 *   card-weight shadow has nothing to fall on there.
 * - **The scrim is shared** with the sheet — see `overlay.ts`.
 *
 * `AlertDialogAction` keeps `destructive` as its DEFAULT variant, because
 * almost every confirm in this app is a deletion or a discard and every
 * existing call site expects a red button with no `variant` prop. It now
 * accepts one, for the confirms that are not — closing a rating year is
 * irreversible without being destructive.
 */

const AlertDialog = AlertDialogPrimitive.Root;
const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
const AlertDialogPortal = AlertDialogPrimitive.Portal;

function AlertDialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Overlay>) {
  return (
    <AlertDialogPrimitive.Overlay
      data-slot="alert-dialog-overlay"
      className={cn(scrim, className)}
      {...props}
    />
  );
}

/**
 * **The window itself never clips; its contents scroll inside it** (owner,
 * 2026-12-22). A combobox portals its list INTO this element (see
 * `ComboboxContent`), and while this element was the one that scrolled, a list
 * longer than the form was cut off at the window's edge — «Освітня програма» on
 * «Дані відділу». `DialogContent` gave up its own clip for the same reason.
 *
 * `bare` is for a caller that lays out its own header, scrolling body and footer.
 */
function AlertDialogContent({
  className,
  children,
  bare = false,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Content> & { bare?: boolean }) {
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border bg-card text-card-foreground shadow-float duration-150',
          // Never taller than the screen (2026-10-07). It had no limit at all, so
          // a long confirmation — a Характеристика line with its consequences,
          // a bulk form — ran off a small screen with its buttons. `vh` first,
          // `svh` where the browser knows it, as `DialogContent` does.
          'max-h-[calc(100vh-2rem)] supports-[height:100svh]:max-h-[calc(100svh-2rem)]',
          'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className
        )}
        {...props}
      >
        {bare ? (
          children
        ) : (
          <div className="grid min-h-0 grid-cols-1 gap-4 overflow-y-auto rounded-[inherit] p-6">
            {children}
          </div>
        )}
      </AlertDialogPrimitive.Content>
    </AlertDialogPortal>
  );
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn('flex flex-col gap-1', className)}
      {...props}
    />
  );
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn('text-base font-semibold tracking-[-0.01em]', className)}
      {...props}
    />
  );
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

function AlertDialogAction({
  className,
  variant = 'destructive',
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Action> & {
  variant?: 'default' | 'destructive';
}) {
  return (
    <AlertDialogPrimitive.Action
      className={cn(buttonVariants({ variant }), className)}
      {...props}
    />
  );
}

function AlertDialogCancel({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Cancel>) {
  return (
    <AlertDialogPrimitive.Cancel
      className={cn(buttonVariants({ variant: 'outline' }), className)}
      {...props}
    />
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
};
