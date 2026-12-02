/** The shared attachment shape: the Leads inbox, the media viewer and the inventory photos all read it. */

export type ThreadId = string;

export type AttachmentKind = 'image' | 'video' | 'file' | 'voice';

/**
 * One file on a message. `path` is an object in the private `chat-media`
 * bucket; `url` is a signed link resolved when the thread is read, and is
 * absent until then (and again once the signature expires).
 */
export interface Attachment {
  kind: AttachmentKind;
  path: string;
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  /** Milliseconds — video or voice only. */
  duration?: number;
  url?: string;
}
