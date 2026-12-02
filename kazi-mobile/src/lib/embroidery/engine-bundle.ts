/**
 * The embroidery engine as a page: `assets/embroidery/engine.js.txt` (built by `scripts/build-embroidery-engine.mjs` from the
 * website's own engine) inside a bare HTML shell. It lives in `assets/` as `.txt` so Metro ships it as a file rather than
 * bundling 270 KB of someone else's code into the app's JavaScript (see `metro.config.js`; the document sheet does the same
 * with html2canvas).
 */
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

let pending: Promise<string> | null = null;

async function load(): Promise<string> {
  // `Asset.fromModule` takes a Metro module id — a `require` is the only way to name the bundled asset.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = Asset.fromModule(require('../../../assets/embroidery/engine.js.txt'));
  if (!asset.localUri) await asset.downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  // The web build serves the file over http; the file system module only reads files on the device.
  const code = Platform.OS === 'web' ? await (await fetch(uri)).text() : await new File(uri).text();
  // "</script" inside the code would end the page's script early.
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><script>${code.split('</script').join('<\\/script')}</script></body></html>`;
}

/** The page that runs the engine. Read once, kept for the rest of the session. */
export function engineHtml(): Promise<string> {
  if (!pending) {
    pending = load().catch((error) => {
      pending = null;
      throw error;
    });
  }
  return pending;
}
