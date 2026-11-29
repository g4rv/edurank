/**
 * A picked file, copied into memory the moment it is picked.
 *
 * Why (2026-11-26): files are uploaded only on Save (`pending-upload.ts`), and a
 * `File` from a picker is a POINTER to the disk, read again when it is sent. A
 * file that changed meanwhile — moved, renamed, locked by antivirus, or kept
 * «online only» by OneDrive — then failed at Save with a message about the
 * network, long after the person had moved on. Read once here, the save never
 * touches the disk again, and a file that cannot be read is refused at the
 * field, where the person can pick another.
 *
 * Holds at most one file's bytes per field; the size limit is checked before.
 * Returns null when the file cannot be read. Never throws.
 */
export async function holdInMemory(file: File): Promise<File | null> {
  try {
    const bytes = await file.arrayBuffer();
    return new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    return null;
  }
}
