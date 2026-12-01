/**
 * Getting a stitch file out of the app. The engine hands back the file's bytes as base64; this writes them to a named file and
 * either offers it to the share sheet (WhatsApp, Drive, e-mail, a USB cable's file manager) or saves it into a folder the person
 * picks. Same two ways out as the billing documents (`lib/pdf/doc-pdf.ts`).
 */
import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { StitchFile } from './types';

const MIME = 'application/octet-stream';

function stitchDir(): Directory {
  const dir = new Directory(Paths.cache, 'embroidery');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/** The file on the device, ready to share or copy. */
export function writeStitchFile(file: StitchFile): File {
  const target = new File(stitchDir(), file.filename);
  if (target.exists) target.delete();
  target.create();
  target.write(file.base64, { encoding: 'base64' });
  return target;
}

function downloadOnWeb(file: StitchFile): void {
  const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: MIME }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** True when the file reached the share sheet (or the browser's downloads); false when sharing is not available. */
export async function shareStitchFile(file: StitchFile): Promise<boolean> {
  if (Platform.OS === 'web') {
    downloadOnWeb(file);
    return true;
  }
  if (!(await Sharing.isAvailableAsync())) return false;
  const written = writeStitchFile(file);
  await Sharing.shareAsync(written.uri, { mimeType: MIME, UTI: 'public.data', dialogTitle: file.filename });
  return true;
}

/** Asks for a folder and writes the file into it. Returns the folder's name, or null if the picker was dismissed. */
export async function saveStitchFileToFolder(file: StitchFile): Promise<string | null> {
  if (Platform.OS === 'web') {
    downloadOnWeb(file);
    return 'Downloads';
  }
  let target: Directory;
  try {
    target = await Directory.pickDirectoryAsync();
  } catch {
    // The picker throws rather than resolving when the person backs out of it.
    return null;
  }
  const written = writeStitchFile(file);
  // On Android the picked folder is a SAF `content://` tree, where a file has to be created through the directory itself.
  if (Platform.OS === 'android') {
    const created = target.createFile(file.filename, MIME);
    created.write(await written.bytes());
  } else {
    const dest = new File(target, file.filename);
    if (dest.exists) dest.delete();
    await written.copy(dest);
  }
  return decodeURIComponent(target.uri.replace(/\/$/, '').split(/[/:]/).pop() ?? 'folder');
}
