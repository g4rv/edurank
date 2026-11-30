'use client';

import * as React from 'react';
import { FileText } from 'lucide-react';
import { toast } from 'sonner';
import { ratingFileUrl } from '@/app/(dashboard)/achievements/file-actions';

/**
 * Opens a rating evidence PDF (3.20, owner 2026-11-30) through a 5-minute link
 * the server issues only to the owner, ADMIN and ННВ. The tab is opened at the
 * click — a browser blocks a window opened after an await.
 */
export function RatingFileButton({ fileId, fileName }: { fileId: string; fileName: string }) {
  const [busy, setBusy] = React.useState(false);

  async function open() {
    const tab = window.open('', '_blank');
    setBusy(true);
    try {
      const result = await ratingFileUrl(fileId);
      if ('error' in result) {
        tab?.close();
        toast.error(result.error);
        return;
      }
      if (tab) tab.location.href = result.url;
      else window.location.href = result.url;
    } catch {
      tab?.close();
      toast.error('Не вдалося відкрити файл');
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={open}
      disabled={busy}
      className="inline-flex items-start gap-1 text-left text-brand underline underline-offset-2 hover:opacity-80 disabled:opacity-60"
    >
      <FileText className="mt-0.5 size-3.5 shrink-0" />
      <span className="break-all">{fileName}</span>
    </button>
  );
}
