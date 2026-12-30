import { useState } from 'react';

import { EditorSection, EditorSheet, Field } from '@/components/ui/editor-kit';
import { settingsDraft, settingsProblem } from '@/data/reddit-leads/rules';
import type { RedditSettings, SettingsDraft, WriteResult } from '@/data/reddit-leads/types';

import { Hint, Notice, useTell } from './common';

export interface SettingsSheetProps {
  visible: boolean;
  settings: RedditSettings;
  canEdit: boolean;
  /** `base` is what the sheet showed when it was opened: only what differs from it is saved. */
  onSave: (draft: SettingsDraft, base: SettingsDraft) => Promise<WriteResult<RedditSettings>>;
  onClose: () => void;
}

/**
 * What the check looks for, in words the team can change without a developer: which subreddits to read, the phrases that make a post a
 * lead, the words that only count together, the phrases that rule a post out, and how many points a post needs to be kept.
 *
 * A change applies to posts found from the next check on; posts already on the list keep the score they had. One line is one phrase;
 * a `*` stands for up to three words ("looking for a * manufacturer" also hits "looking for a high-end outerwear manufacturer").
 * Only the lists this person changed are saved, so a colleague's change to another list is not written back over.
 */
export function SettingsSheet({ visible, settings, canEdit, onSave, onClose }: SettingsSheetProps) {
  const tell = useTell(visible);
  const [start] = useState<SettingsDraft>(() => settingsDraft(settings)); // as opened: set once
  const [draft, setDraft] = useState<SettingsDraft>(start);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (k: keyof SettingsDraft) => (v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setError('');
  };
  const dirty = (Object.keys(start) as (keyof SettingsDraft)[]).some((k) => start[k] !== draft[k]);
  const problem = settingsProblem(draft);

  async function save() {
    if (saving || !canEdit) return;
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError('');
    const res = await onSave(draft, start);
    setSaving(false);
    if (res.ok) onClose();
    else tell(setError, res.message ?? 'Not saved.');
  }

  return (
    <EditorSheet
      visible={visible}
      title="What to look for"
      dirty={dirty}
      saving={saving}
      blockedReason={problem || undefined}
      readOnly={!canEdit}
      readOnlyNote="You can read what the check looks for but not change it. Ask an admin for Edit on Reddit Leads."
      saveLabel="Save"
      onClose={onClose}
      onDiscard={onClose}
      onSave={save}
    >
      <Hint>Used by every check from now on. Posts already on the list keep the score they had.</Hint>

      <EditorSection label="Subreddits to read">
        <Field value={draft.subs} onChange={set('subs')} editable={canEdit} multiline lines={6} autoCapitalize="none" />
        <Hint>One per line, like ClothingStartups. Only the newest 300 posts of each are read per check.</Hint>
      </EditorSection>

      <EditorSection label="Strong phrases">
        <Field value={draft.strong} onChange={set('strong')} editable={canEdit} multiline lines={6} autoCapitalize="none" />
        <Hint>One phrase per line. Each one a post contains is worth 40 points: one is enough. A * stands for up to three words.</Hint>
      </EditorSection>

      <EditorSection label="Weak words">
        <Field value={draft.weak} onChange={set('weak')} editable={canEdit} multiline lines={5} autoCapitalize="none" />
        <Hint>Each is worth 10 points, so they only make a lead together.</Hint>
      </EditorSection>

      <EditorSection label="Rule a post out">
        <Field value={draft.block} onChange={set('block')} editable={canEdit} multiline lines={5} autoCapitalize="none" />
        <Hint>A post with any of these is dropped, whatever else it says: sellers advertising, jobs, careers.</Hint>
      </EditorSection>

      <EditorSection label="Points a post needs">
        <Field value={draft.minScore} onChange={set('minScore')} editable={canEdit} keyboardType="number-pad" autoCapitalize="none" maxLength={3} />
        <Hint>30 keeps a post with one strong phrase or three weak words. Higher means fewer, surer leads.</Hint>
      </EditorSection>

      {/* last, so it sits right above the Save bar: that is where the person is looking after pressing Save */}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </EditorSheet>
  );
}
