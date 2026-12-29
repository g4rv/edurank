'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { ProfileCheckDetails } from '@/components/admin/profile-check-details';
import {
  PLATFORM_LABELS,
  PLATFORM_STATUS_LABELS,
  emptyCellText,
  metricAll,
} from '@/lib/profile-check/labels';
import { PLATFORMS, type PlatformStatus } from '@/lib/profile-check/types';
import type { ProfileCheckRow } from '@/lib/queries/list-profile-checks';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';

const TONE: Record<PlatformStatus, 'ok' | 'warn' | 'destructive' | 'muted'> = {
  ok: 'ok',
  warning: 'warn',
  error: 'destructive',
  failed: 'destructive',
  no_link: 'muted',
  not_implemented: 'muted',
};

/**
 * One row per person, a pill per platform; a row opens that person's result
 * (`ProfileCheckDetails`).
 */
export function ProfileCheckTable({ rows }: { rows: ProfileCheckRow[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rows.find((r) => r.staffId === openId) ?? null;

  return (
    <>
      <Table
        // Platform columns are as wide as their widest pill; name and кафедра
        // share the rest equally.
        columns={[null, null, ...PLATFORMS.map(() => '9.5rem')]}
        minWidth="60rem"
        // The page scrolls; a capped table would open a second scrollbar inside it.
        containerClassName="max-h-none"
        head={
          <TableRow>
            <TableHead>НПП</TableHead>
            <TableHead>Кафедра</TableHead>
            {PLATFORMS.map((p) => (
              <TableHead key={p} className="px-3">
                {PLATFORM_LABELS[p]}
              </TableHead>
            ))}
          </TableRow>
        }
      >
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.staffId}
              hoverable
              className="cursor-pointer"
              onClick={() => setOpenId(row.staffId)}
            >
              <TableCell className="font-medium">{row.name}</TableCell>
              <TableCell muted>{row.department ?? '—'}</TableCell>
              {PLATFORMS.map((p) => {
                const cell = row.cells[p];
                const h = metricAll(cell?.checks.find((c) => c.field === 'h_index'));
                return (
                  <TableCell key={p} className="px-3">
                    {cell ? (
                      <span className="inline-flex items-center gap-2">
                        <Badge tone={TONE[cell.status]}>
                          {PLATFORM_STATUS_LABELS[cell.status]}
                        </Badge>
                        {h !== null && (
                          <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                            h {h}
                          </span>
                        )}
                      </span>
                    ) : (
                      <Badge tone="muted">{emptyCellText(row.links[p])}</Badge>
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {/* Keyed by person, so it always opens on the first platform */}
      {open && (
        <ProfileCheckDetails key={open.staffId} row={open} onClose={() => setOpenId(null)} />
      )}
    </>
  );
}
