'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { logWarning } from '@/lib/log';

// A file goes from the browser straight to R2 (`lib/files/pending-upload.ts`), so
// when that PUT fails the server never hears of it: the person saw «не вдалося
// завантажити файл» and the log held nothing to say why (2026-11-26, a diploma
// scan that failed for one person and worked for everybody else). The browser
// now reports the kind of failure here, and it lands in the log beside every
// other entry, findable by `userId` and time.

const reportSchema = z.object({
  kind: z.enum(['refused', 'blocked', 'timeout']),
  /** R2's HTTP status when it answered; none when the request never got through */
  status: z.number().int().min(100).max(599).optional(),
});

export async function reportUploadFailure(input: z.input<typeof reportSchema>): Promise<void> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return;

  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return;

  const userAgent = (await headers()).get('user-agent')?.slice(0, 300) ?? null;
  logWarning('files.uploadFailed', 'The browser could not upload a file to storage', {
    userId,
    kind: parsed.data.kind,
    status: parsed.data.status ?? null,
    userAgent,
  });
}
