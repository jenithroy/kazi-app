import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { logActivity } from '@/lib/supabase/activity-log';

import type { PersonEvent, PersonName, PersonProfile } from './types';

type Row = Record<string, unknown>;

const str = (v: unknown): string => (v == null ? '' : String(v));
const orNull = (v: unknown): string | null => {
  const s = str(v).trim();
  return s ? s : null;
};

/** Pictures are stored at this width. The bucket is public and each file is small, same as the website's. */
const AVATAR_WIDTH = 256;
const AVATAR_BUCKET = 'avatars';

/** Every person's id and name, for linking a name to a profile. */
export async function fetchPeopleNames(): Promise<PersonName[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await getSupabase().from('fs_employees').select('id, name');
  if (error) throw new Error(`Could not load people: ${error.message}`);
  return ((data ?? []) as Row[]).map((r) => ({ id: str(r.id), name: str(r.name).trim() })).filter((p) => p.id && p.name);
}

/** Picture URL by person id, for everyone who has one. */
export async function fetchAvatarUrls(): Promise<Record<string, string>> {
  if (!isSupabaseConfigured) return {};
  const { data, error } = await getSupabase().from('person_avatars').select('person_id, url');
  if (error) throw new Error(`Could not load pictures: ${error.message}`);
  const out: Record<string, string> = {};
  for (const r of (data ?? []) as Row[]) {
    const id = str(r.person_id);
    const url = str(r.url).trim();
    if (id && url) out[id] = url;
  }
  return out;
}

export async function fetchPersonProfile(personId: string): Promise<PersonProfile | null> {
  if (!isSupabaseConfigured) return null;
  const sb = getSupabase();
  const [emp, avatar] = await Promise.all([
    sb.from('fs_employees').select('id, name, email, role, location, status, joinDate, phone, address').eq('id', personId).maybeSingle(),
    sb.from('person_avatars').select('url').eq('person_id', personId).maybeSingle(),
  ]);
  if (emp.error) throw new Error(`Could not load the profile: ${emp.error.message}`);
  if (!emp.data) return null;
  const r = emp.data as Row;
  return {
    id: str(r.id),
    name: str(r.name).trim(),
    email: orNull(r.email),
    role: str(r.role).trim(),
    location: orNull(r.location),
    status: orNull(r.status),
    joinDate: orNull(r.joinDate),
    phone: orNull(r.phone),
    address: orNull(r.address),
    avatarUrl: avatar.data ? orNull((avatar.data as Row).url) : null,
  };
}

/** What this person did most recently, from the same tracked feed the Usage page reads. */
export async function fetchPersonEvents(personId: string, limit = 25): Promise<PersonEvent[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await getSupabase()
    .from('activity_feed')
    .select('id, action, target, section_label, path, created_at')
    .eq('person_id', personId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load activity: ${error.message}`);
  return ((data ?? []) as Row[]).map((r) => ({
    id: str(r.id),
    at: str(r.created_at),
    action: str(r.action),
    target: orNull(r.target),
    section: orNull(r.section_label),
    path: orNull(r.path),
  }));
}

/**
 * Saves the person's own phone and address. Only those two columns are written, and the database refuses the write for
 * anyone else. The change is logged with the fields it touched.
 */
export async function updateContact(personId: string, contact: { phone: string; address: string }, changed: string[]): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { data, error } = await getSupabase()
    .from('people')
    .update({
      phone: contact.phone.trim() || null,
      address: contact.address.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', personId)
    .select('id');
  if (error) throw new Error(`Could not save: ${error.message}`);
  if (!data || data.length === 0) throw new Error('Your details were not saved. The database did not accept the change.');
  void logActivity({ action: 'update', target: 'Profile', detail: { personId, fields: changed }, path: '/profile' });
}

/** Lets the person choose a picture from their photos. Resolves to the local file, or null if they cancel. */
export async function pickAvatar(): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error('Allow access to your photos to choose a picture.');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    allowsMultipleSelection: false,
  });
  if (result.canceled) return null;
  return result.assets[0].uri;
}

/** Shrinks the picked picture, uploads it under the person's own folder, and points their profile at it. */
export async function setAvatar(personId: string, localUri: string): Promise<string> {
  if (!isSupabaseConfigured) return localUri;
  const rendered = await ImageManipulator.manipulate(localUri).resize({ width: AVATAR_WIDTH }).renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  const bytes = await new File(saved.uri).arrayBuffer();

  const sb = getSupabase();
  const path = `${personId}/${Date.now()}.jpg`;
  const upload = await sb.storage.from(AVATAR_BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  if (upload.error) throw new Error(`Upload failed: ${upload.error.message}`);
  const url = sb.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;

  const { error } = await sb
    .from('person_avatars')
    .upsert({ person_id: personId, url, updated_at: new Date().toISOString() }, { onConflict: 'person_id' });
  if (error) throw new Error(`Could not save the picture: ${error.message}`);
  void logActivity({ action: 'update', target: 'Profile photo', detail: { personId }, path: '/profile' });
  return url;
}

export async function clearAvatar(personId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await getSupabase().from('person_avatars').delete().eq('person_id', personId);
  if (error) throw new Error(`Could not remove the picture: ${error.message}`);
  void logActivity({ action: 'delete', target: 'Profile photo', detail: { personId }, path: '/profile' });
}
