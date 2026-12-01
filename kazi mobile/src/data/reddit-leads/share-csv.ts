/**
 * Getting a spreadsheet (CSV) out of the app: written to a named file and handed to the share sheet (WhatsApp, Drive, e-mail, the
 * email tool's own app). On the web build it downloads. Same way out as the stitch files (`lib/embroidery/save-file.ts`).
 */

import * as Sharing from 'expo-sharing';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

/** A byte-order mark first, so a spreadsheet reads the letters as UTF-8. */
const BOM = '﻿';

function downloadOnWeb(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([BOM, text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** True when the file reached the share sheet (or the browser's downloads); false when sharing is not available. */
export async function shareCsv(text: string, filename: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    downloadOnWeb(text, filename);
    return true;
  }
  if (!(await Sharing.isAvailableAsync())) return false;
  const dir = new Directory(Paths.cache, 'reddit-leads');
  if (!dir.exists) dir.create({ intermediates: true });
  const target = new File(dir, filename);
  if (target.exists) target.delete();
  target.create();
  target.write(BOM + text);
  await Sharing.shareAsync(target.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: filename });
  return true;
}
