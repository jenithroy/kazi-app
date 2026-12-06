/**
 * Choosing a picture for the Digitizer: from the photo library, the camera, or a file (the only way to bring in an SVG).
 * The picture is made ready for the engine here, because the engine page is a string and a phone photo is 12 million pixels:
 * it is scaled so its long side is at most 2200 px (the engine looks at 1600 px anyway), and handed over as a data URL.
 * Pictures that may have see-through parts stay PNG; photographs become JPEG.
 */
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { inAppCameraAvailable, takePhotoInApp } from '@/lib/camera/request';

export type PictureSource = 'library' | 'camera' | 'file';

export interface PreparedPicture {
  /** The picture as a data URL the engine page can draw. */
  dataUrl: string;
  /** The file's name without its extension: it names the design. */
  name: string;
}

/** A problem the person can do something about, in plain words. */
export class PictureError extends Error {}

const MAX_EDGE = 2200;
const JPEG_QUALITY = 0.92;

const isSvg = (mime?: string | null, name?: string | null) => mime === 'image/svg+xml' || /\.svg$/i.test(name ?? '');
/** Formats that can have see-through parts (a client's logo with no background) keep them; the rest are photographs. */
const keepsAlpha = (mime?: string | null, name?: string | null) => /png|webp|gif|bmp/i.test(mime ?? '') || /\.(png|webp|gif|bmp)$/i.test(name ?? '');

const baseName = (name?: string | null) => (name ?? 'design').replace(/\.[^.]+$/, '') || 'design';

async function svgDataUrl(uri: string): Promise<string> {
  const text = Platform.OS === 'web' ? await (await fetch(uri)).text() : await new File(uri).text();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
}

async function rasterDataUrl(uri: string, mime?: string | null, name?: string | null): Promise<string> {
  const source = await ImageManipulator.manipulate(uri).renderAsync();
  const longEdge = Math.max(source.width, source.height);
  let image = source;
  if (longEdge > MAX_EDGE) {
    const k = MAX_EDGE / longEdge;
    image = await ImageManipulator.manipulate(source)
      .resize({ width: Math.round(source.width * k), height: Math.round(source.height * k) })
      .renderAsync();
  }
  const png = keepsAlpha(mime, name ?? uri);
  const saved = await image.saveAsync({ format: png ? SaveFormat.PNG : SaveFormat.JPEG, compress: JPEG_QUALITY, base64: true });
  if (!saved.base64) throw new PictureError('That picture could not be read.');
  return `data:${png ? 'image/png' : 'image/jpeg'};base64,${saved.base64}`;
}

async function prepare(uri: string, mime?: string | null, name?: string | null): Promise<PreparedPicture> {
  try {
    const dataUrl = isSvg(mime, name) ? await svgDataUrl(uri) : await rasterDataUrl(uri, mime, name);
    return { dataUrl, name: baseName(name) };
  } catch (error) {
    if (error instanceof PictureError) throw error;
    throw new PictureError('That file could not be opened as a picture. Try a PNG, JPG or SVG.');
  }
}

/** Ask the person for a picture. Returns null when they back out. */
export async function pickPicture(source: PictureSource): Promise<PreparedPicture | null> {
  if (source === 'file') {
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/*'], copyToCacheDirectory: true });
    const asset = result.canceled ? null : result.assets[0];
    return asset ? prepare(asset.uri, asset.mimeType, asset.name) : null;
  }

  // Taken and cropped in the app where the build has the camera module; the phone's own camera app is the fallback.
  if (source === 'camera' && inAppCameraAvailable()) {
    const taken = await takePhotoInApp();
    return taken ? prepare(taken, 'image/jpeg', null) : null;
  }

  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new PictureError('Kazi needs permission to use your camera. You can grant it in Settings.');
  } else {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) throw new PictureError('Kazi needs permission to use your photo library. You can grant it in Settings.');
  }
  // Quality 1: the picker's own compression would smear the edges the engine needs; `prepare` does the scaling.
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets[0];
  return asset ? prepare(asset.uri, asset.mimeType, asset.fileName) : null;
}
