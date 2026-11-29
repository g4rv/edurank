import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/log', () => ({ logWarning: vi.fn() }));
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ 'user-agent': 'TestBrowser/1.0' })),
}));

import { auth } from '@/lib/auth';
import { logWarning } from '@/lib/log';
import { reportUploadFailure } from './actions';

const signedIn = () =>
  (auth as unknown as Mock).mockResolvedValue({ user: { id: 'u1', role: 'USER', staffId: 's1' } });

describe('reportUploadFailure', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('logs what went wrong, for whom and in which browser', async () => {
    signedIn();
    await reportUploadFailure({ kind: 'refused', status: 403 });
    expect(logWarning).toHaveBeenCalledWith('files.uploadFailed', expect.any(String), {
      userId: 'u1',
      kind: 'refused',
      status: 403,
      userAgent: 'TestBrowser/1.0',
    });
  });

  it('logs a blocked upload, which has no status', async () => {
    signedIn();
    await reportUploadFailure({ kind: 'blocked' });
    expect(logWarning).toHaveBeenCalledWith(
      'files.uploadFailed',
      expect.any(String),
      expect.objectContaining({ kind: 'blocked', status: null })
    );
  });

  it('writes nothing for somebody signed out', async () => {
    (auth as unknown as Mock).mockResolvedValue(null);
    await reportUploadFailure({ kind: 'blocked' });
    expect(logWarning).not.toHaveBeenCalled();
  });

  it('writes nothing for a report it does not recognise', async () => {
    signedIn();
    await reportUploadFailure({ kind: 'anything <script>', status: 'x' } as never);
    expect(logWarning).not.toHaveBeenCalled();
  });
});
