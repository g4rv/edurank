import { describe, expect, it } from 'vitest';
import { holdInMemory } from './hold-in-memory';

describe('holdInMemory', () => {
  it('returns a copy with the same name, type and bytes, detached from the original', async () => {
    const original = new File(['scan bytes'], 'диплом_page-0001.jpg', { type: 'image/jpeg' });
    const copy = await holdInMemory(original);
    expect(copy).not.toBeNull();
    expect(copy).not.toBe(original);
    expect(copy!.name).toBe('диплом_page-0001.jpg');
    expect(copy!.type).toBe('image/jpeg');
    expect(await copy!.text()).toBe('scan bytes');
  });

  it('returns null when the file on disk can no longer be read', async () => {
    // What a browser gives for a file moved, locked or left «online only» in
    // OneDrive after it was picked: reading it rejects.
    class Unreadable extends File {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return Promise.reject(new DOMException('gone', 'NotReadableError'));
      }
    }
    const file = new Unreadable(['x'], 'a.jpg', { type: 'image/jpeg' });
    expect(await holdInMemory(file)).toBeNull();
  });
});
