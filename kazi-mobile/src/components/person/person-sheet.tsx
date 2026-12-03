import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { SlideInLeft, SlideInRight } from 'react-native-reanimated';
import { router } from 'expo-router';

import { ROLE_LABEL } from '@/auth/roles';
import { useAuth } from '@/auth/auth-context';
import { useToast } from '@/components/toast/toast-provider';
import { Avatar } from '@/components/ui/avatar';
import { askConfirm } from '@/components/ui/ask-confirm';
import { BottomSheet, dismissAllSheets } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { DualDate } from '@/components/ui/dual-date';
import { Icon, type IconName } from '@/components/ui/icon';
import { roleIconName } from '@/components/ui/role-icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { TextField } from '@/components/ui/text-field';
import { isRelayConfigured } from '@/data/bug-reports/api';
import { useAddBugReport } from '@/data/bug-reports/hooks';
import type { BugReportDraft } from '@/data/bug-reports/types';
import { pickAvatar } from '@/data/profile/api';
import { useClearAvatar, usePeopleNames, usePersonEvents, usePersonProfile, useSetAvatar, useUpdateContact } from '@/data/profile/hooks';
import { initialsOf, resolvePersonId } from '@/data/profile/resolve';
import type { PersonEvent } from '@/data/profile/types';
import { useBackHandler } from '@/lib/use-back-handler';
import { useKeyboardInset } from '@/lib/use-keyboard-inset';
import { isSupabaseConfigured } from '@/lib/supabase';
import { AccessSummary } from '@/screens/account/access-summary';
import { AccountActions } from '@/screens/account/session-actions';
import { EMPTY_DRAFT, ReportForm } from '@/screens/bug-reports/report-form';
import { RoleSwitcher } from '@/screens/more/role-switcher';
import { useTheme } from '@/theme/theme-provider';
import { fontFamily, tabularNums } from '@/theme';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { closePerson, useOpenPerson } from './person-sheet-store';

const ACTION_WORD: Record<string, string> = {
  view: 'Viewed',
  update: 'Updated',
  create: 'Created',
  delete: 'Deleted',
  approve: 'Approved',
  move: 'Moved',
};

/** Stored codes such as `sign_in` read as a plain phrase: "Sign in". */
function plain(text: string): string {
  const spaced = text.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function describe(event: PersonEvent): string {
  const verb = ACTION_WORD[event.action] ?? plain(event.action);
  return event.target ? `${verb} ${event.target}` : verb;
}

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

type PersonDetails = NonNullable<ReturnType<typeof usePersonProfile>['data']>;

/** The main view of your own profile, or one of the panels opened from it. */
type Panel = 'profile' | 'access' | 'activity' | 'report';
/** Which way the next view slides in: forward into a panel, back to the main view, or not at all when the sheet opens. */
type Direction = 'none' | 'forward' | 'back';

/** What the profile asks of whatever draws it, so the same content can sit in a sheet or on a page of its own. */
interface ProfilePageProps {
  title: string;
  scrollRef: React.RefObject<ScrollView | null>;
  onScrollOffset: (y: number) => void;
  onContentSizeChange: () => void;
  /** Inside a panel this steps back to the main view and returns `true`; on the main view it returns `false`. */
  onBackPress: () => boolean;
  children: ReactNode;
}

/** The same profile drawn as a page of its own, taking what the sheet would be given. */
function ProfilePage({ title, scrollRef, onScrollOffset, onContentSizeChange, onBackPress, children }: ProfilePageProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardStyle = useKeyboardInset(0);
  useBackHandler(() => onBackPress());

  const back = () => {
    if (onBackPress()) return;
    if (router.canGoBack()) router.back();
    else router.navigate('/');
  };

  return (
    <Animated.View style={[{ flex: 1, backgroundColor: theme.screen }, keyboardStyle]}>
      <ScreenHeader title={title} onBack={back} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 8, paddingBottom: 26 + insets.bottom, gap: 20 }}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => onScrollOffset(e.nativeEvent.contentOffset.y)}
        onContentSizeChange={() => onContentSizeChange()}
      >
        {children}
      </ScrollView>
    </Animated.View>
  );
}

/**
 * The profile of the person whose picture or name was tapped. Your own profile
 * is the one you can edit: the picture can be changed and the phone and address
 * edited. Access, recent activity and report a bug each open as a panel that
 * slides in from the right, and go back with the arrow. Change password, report
 * a bug and sign out sit at the foot. The role icon beside the name opens
 * Roles & Duties. Other people's profiles show what the database lets you see.
 * Mounted once at the root, opened from anywhere by `openPerson`. With `page` it is your own profile as a page of its own
 * (More > Profile), not a sheet.
 */
export function PersonSheet({ page = false }: { page?: boolean }) {
  const theme = useTheme();
  const toast = useToast();
  const stored = useOpenPerson();
  const { profile } = useAuth();
  // As a page it is always the signed-in person; as a sheet, whoever was tapped.
  const own = useMemo(
    () => (page && profile ? { id: profile.personId ?? null, name: profile.name } : null),
    [page, profile?.personId, profile?.name], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const open = page ? own : stored;
  const people = usePeopleNames();

  const id = open ? (open.id ?? resolvePersonId(open.name, people.data)) : null;
  const person = usePersonProfile(id);
  const events = usePersonEvents(id);
  const setAvatar = useSetAvatar(id);
  const clearAvatar = useClearAvatar(id);
  const updateContact = useUpdateContact(id);
  const addReport = useAddBugReport();

  const data = person.data;
  const isSelf = !!id && id === profile?.personId;

  const [panel, setPanel] = useState<Panel>('profile');
  const [direction, setDirection] = useState<Direction>('none');
  const [bugDraft, setBugDraft] = useState<BugReportDraft>({ ...EMPTY_DRAFT });
  // Read by the scroll callbacks, which can fire in the middle of a panel change.
  const panelRef = useRef<Panel>('profile');
  const scrollRef = useRef<ScrollView | null>(null);
  // Where the main view was scrolled to, so going back to it lands in the same place.
  const profileOffset = useRef(0);
  const restoreOffset = useRef<number | null>(null);

  // Each time the sheet opens it starts on the main view, at the top.
  useEffect(() => {
    panelRef.current = 'profile';
    profileOffset.current = 0;
    restoreOffset.current = null;
    setPanel('profile');
    setDirection('none');
  }, [open]);

  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  useEffect(() => {
    if (!data) return;
    setPhone(data.phone ?? '');
    setAddress(data.address ?? '');
  }, [data?.id, data?.phone, data?.address]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = [
    ...(data && phone.trim() !== (data.phone ?? '') ? ['phone'] : []),
    ...(data && address.trim() !== (data.address ?? '') ? ['address'] : []),
  ];
  const name = data?.name ?? open?.name ?? '';

  function openPanel(next: Exclude<Panel, 'profile'>) {
    panelRef.current = next;
    setDirection('forward');
    setPanel(next);
    // A panel always opens at its top, whatever the main view was scrolled to.
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }

  function backToProfile() {
    panelRef.current = 'profile';
    restoreOffset.current = profileOffset.current;
    setDirection('back');
    setPanel('profile');
    // The content-size callback below normally restores the position. This is the fallback if the height did not change.
    setTimeout(() => {
      if (restoreOffset.current === null) return;
      scrollRef.current?.scrollTo({ y: restoreOffset.current, animated: false });
      restoreOffset.current = null;
    }, 120);
  }

  /** The Android back button: inside a panel it steps back to the profile; on the profile it closes the sheet as usual. */
  function onHardwareBack(): boolean {
    if (panelRef.current === 'profile') return false;
    backToProfile();
    return true;
  }

  /** The role icon: closes every open menu, which are modals over the page behind them, and opens Roles & Duties. */
  function openRoles() {
    dismissAllSheets();
    router.push('/roles');
  }

  function onScrollOffset(y: number) {
    if (panelRef.current === 'profile') profileOffset.current = y;
  }

  function onContentSizeChange() {
    if (restoreOffset.current === null || panelRef.current !== 'profile') return;
    scrollRef.current?.scrollTo({ y: restoreOffset.current, animated: false });
    restoreOffset.current = null;
  }

  async function changePhoto() {
    try {
      const uri = await pickAvatar();
      if (!uri) return;
      await setAvatar.mutateAsync(uri);
      toast.show({ message: 'Profile picture updated', tone: 'ok' });
    } catch (err) {
      toast.show({ message: err instanceof Error ? err.message : 'Could not change the picture', tone: 'bad' });
    }
  }

  async function removePhoto() {
    try {
      await clearAvatar.mutateAsync();
      toast.show({ message: 'Profile picture removed', tone: 'ok' });
    } catch (err) {
      toast.show({ message: err instanceof Error ? err.message : 'Could not remove the picture', tone: 'bad' });
    }
  }

  async function saveContact() {
    if (changed.length === 0) return;
    try {
      await updateContact.mutateAsync({ phone, address, changed });
      toast.show({ message: 'Details saved', tone: 'ok' });
    } catch (err) {
      toast.show({ message: err instanceof Error ? err.message : 'Could not save', tone: 'bad' });
    }
  }

  function patchBugDraft(patch: Partial<BugReportDraft>) {
    setBugDraft((d) => ({ ...d, ...patch }));
  }

  function submitBug() {
    addReport.mutate(
      { draft: bugDraft, reportedBy: profile?.name ?? 'You' },
      {
        onSuccess: (created) =>
          toast.show({
            message: isRelayConfigured() ? `${created.ref} sent to Discord` : `${created.ref} saved on this phone`,
            tone: 'ok',
          }),
        onError: (err) => toast.show({ message: err instanceof Error ? err.message : 'Report not sent', tone: 'bad' }),
      },
    );
    setBugDraft({ ...EMPTY_DRAFT });
    backToProfile();
  }

  const transition =
    direction === 'forward' ? SlideInRight.duration(240) : direction === 'back' ? SlideInLeft.duration(240) : undefined;

  const activityList = events.isLoading ? (
    <Text style={[styles.note, { color: theme.textSecondary }]}>Loading…</Text>
  ) : events.data && events.data.length > 0 ? (
    events.data.map((e) => (
      <View key={e.id} style={[styles.event, { borderColor: theme.border }]}>
        <Text style={[styles.eventTitle, { color: theme.textPrimary }]} numberOfLines={1}>
          {describe(e)}
        </Text>
        <Text style={[styles.eventMeta, tabularNums, { color: theme.textSecondary }]} numberOfLines={1}>
          {[e.section ? plain(e.section) : null, when(e.at)].filter(Boolean).join(' · ')}
        </Text>
      </View>
    ))
  ) : (
    <Text style={[styles.note, { color: theme.textSecondary }]}>Nothing tracked yet.</Text>
  );

  /** The picture on the left; the name, with its role icon at the end of the line, on the right. */
  function identityBlock(d: PersonDetails) {
    return (
      <View style={styles.identity}>
        <View style={styles.avatarWrap}>
          <Pressable
            onPress={isSelf ? changePhoto : undefined}
            disabled={!isSelf}
            accessibilityRole={isSelf ? 'button' : undefined}
            accessibilityLabel={isSelf ? 'Change profile photo' : undefined}
          >
            <Avatar initials={initialsOf(d.name)} imageUrl={d.avatarUrl} size="xl" shape="circle" />
          </Pressable>
          {isSelf ? (
            <Pressable
              onPress={changePhoto}
              accessibilityRole="button"
              accessibilityLabel="Change photo"
              hitSlop={6}
              style={[styles.cameraBadge, { backgroundColor: theme.accent, borderColor: theme.surfaceRaised }]}
            >
              <Icon name="camera" size={13} color={theme.accentText} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.identityText}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: theme.textPrimary }]} numberOfLines={1}>
              {d.name}
            </Text>
            {d.role ? (
              <Pressable onPress={openRoles} accessibilityRole="button" accessibilityLabel={`${d.role}. Open Roles & Duties`} hitSlop={10} style={styles.roleMark}>
                <Icon name={roleIconName(d.role)} size={11} color={theme.accentShade} />
              </Pressable>
            ) : null}
          </View>
          {isSelf && d.avatarUrl ? (
            <Pressable
              onPress={() => askConfirm({ title: 'Remove your photo?', body: 'Your initials are shown instead.', confirmLabel: 'Remove' }, removePhoto)}
              accessibilityRole="button"
              hitSlop={8}
            >
              <Text style={[styles.link, { color: theme.accent }]}>Remove photo</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  /** A panel's header, pinned above its scrolling content: the way back and the panel's name. It slides in with the panel. */
  function panelHeader(title: string) {
    return (
      <Animated.View key={panel} entering={transition} style={styles.panelHeader}>
        <BackRow label="Profile" onPress={backToProfile} />
        <Text style={[styles.heading, { color: theme.textPrimary }]}>{title}</Text>
      </Animated.View>
    );
  }

  /** Your own profile: the main view and its three panels. */
  function selfContent(d: PersonDetails) {
    if (panel === 'access') {
      return (
        <>
          <AccessSummary />
        </>
      );
    }
    if (panel === 'activity') {
      return (
        <>
          {activityList}
        </>
      );
    }
    if (panel === 'report') {
      return (
        <>
          <ReportForm draft={bugDraft} onChange={patchBugDraft} onSubmit={submitBug} />
        </>
      );
    }
    return (
      <>
        {identityBlock(d)}

        <View style={styles.facts}>
          {d.joinDate ? (
            <View style={styles.line}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Joined</Text>
              <DualDate iso={d.joinDate} size={13} />
            </View>
          ) : null}
          {d.email ? (
            <View style={styles.line}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Email</Text>
              <Text style={[styles.value, { color: theme.textPrimary }]} numberOfLines={1}>
                {d.email}
              </Text>
            </View>
          ) : null}
          {profile ? (
            <View style={styles.line}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Access role</Text>
              <Text style={[styles.value, { color: theme.textPrimary }]}>{ROLE_LABEL[profile.role]}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.editBlock}>
          <TextField label="Phone" value={phone} onChangeText={setPhone} placeholder="+977-" keyboardType="phone-pad" />
          <TextField label="Address" value={address} onChangeText={setAddress} placeholder="City, District" autoCapitalize="words" />
          {/* Only once something has changed: the picture saves as soon as it is picked, so it never needs this button. */}
          {changed.length > 0 ? (
            <Button label="Save details" onPress={saveContact} loading={updateContact.isPending} fullWidth />
          ) : null}
        </View>

        <View style={[styles.navCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <NavRow icon="shield" label="Your access" onPress={() => openPanel('access')} />
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <NavRow icon="activity" label="Recent activity" onPress={() => openPanel('activity')} />
        </View>

        {isSupabaseConfigured ? null : <RoleSwitcher />}
        <AccountActions email={profile?.email ?? d.email ?? ''} onReportBug={() => openPanel('report')} />
      </>
    );
  }

  /** Someone else's profile: what the database lets you see, and their recent activity. */
  function otherContent(d: PersonDetails) {
    return (
      <>
        {identityBlock(d)}
        <View style={styles.facts}>
          {d.joinDate ? (
            <View style={styles.line}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Joined</Text>
              <DualDate iso={d.joinDate} size={13} />
            </View>
          ) : null}
          {d.email ? (
            <View style={styles.line}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Email</Text>
              <Text style={[styles.value, { color: theme.textPrimary }]}>{d.email}</Text>
            </View>
          ) : null}
          {d.phone ? (
            <View style={styles.line}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Phone</Text>
              <Text style={[styles.value, tabularNums, { color: theme.textPrimary }]}>{d.phone}</Text>
            </View>
          ) : null}
          {d.address ? (
            <View style={styles.line}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Address</Text>
              <Text style={[styles.value, { color: theme.textPrimary }]}>{d.address}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.heading, { color: theme.textPrimary }]}>Recent activity</Text>
        {activityList}
      </>
    );
  }

  const panelTitles: Partial<Record<Panel, string>> = {
    access: 'Your access',
    activity: 'Recent activity',
    report: 'Report a bug',
  };
  const pinned = isSelf && data && panel !== 'profile' ? panelHeader(panelTitles[panel] ?? '') : undefined;

  const content = !id ? (
    <Text style={[styles.note, { color: theme.textSecondary }]}>
      {name ? `No one matches “${name}” exactly, so there is no profile to open.` : 'There is no profile to open.'}
    </Text>
  ) : person.isLoading ? (
    <Text style={[styles.note, { color: theme.textSecondary }]}>Loading the profile…</Text>
  ) : !data ? (
    <Text style={[styles.note, { color: theme.textSecondary }]}>This profile is not available to you.</Text>
  ) : (
    <Animated.View key={panel} entering={transition} style={styles.body}>
      {isSelf ? selfContent(data) : otherContent(data)}
    </Animated.View>
  );

  if (page) {
    return (
      <ProfilePage
        title={pinned ? (panelTitles[panel] ?? 'Profile') : 'Profile'}
        scrollRef={scrollRef}
        onScrollOffset={onScrollOffset}
        onContentSizeChange={onContentSizeChange}
        onBackPress={onHardwareBack}
      >
        {content}
      </ProfilePage>
    );
  }

  return (
    <BottomSheet
      visible={!!open}
      onClose={closePerson}
      title={name || 'Profile'}
      maxHeight={720}
      scrollRef={scrollRef}
      onScrollOffset={onScrollOffset}
      onContentSizeChange={onContentSizeChange}
      onBackPress={onHardwareBack}
      pinned={pinned}
    >
      {content}
    </BottomSheet>
  );
}

/** A row in the navigation card: an icon, the label, and an arrow. Each icon and the arrow sit in a 20px box, the label on a 20px line, so they share one centre. */
function NavRow({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.navRow, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={styles.rowSlot}>
        <Icon name={icon} size={17} color={theme.textPrimary} />
      </View>
      <Text style={[styles.navLabel, { color: theme.textPrimary }]}>{label}</Text>
      <View style={styles.rowSlot}>
        <Icon name="chevron-right" size={17} color={theme.textSecondary} />
      </View>
    </Pressable>
  );
}

/** The way back from a panel. The arrow and the label share one 20px line, so they line up. */
function BackRow({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.backRow} hitSlop={8}>
      <View style={styles.backIcon}>
        <Icon name="chevron-left" size={18} color={theme.textPrimary} />
      </View>
      <Text style={[styles.backLabel, { color: theme.textPrimary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  note: { fontSize: 13.5, lineHeight: 19 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  avatarWrap: { width: 88, height: 88 },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: { flex: 1, gap: 1, alignItems: 'flex-start' },
  // Level with the middle of the name's capitals, which sit below the middle of its line.
  roleMark: { top: 1.67 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'stretch' },
  name: { flexShrink: 1, fontFamily: fontFamily.semibold, fontSize: 18, textAlign: 'left' },
  link: { fontFamily: fontFamily.semibold, fontSize: 12.5, marginTop: 2 },
  facts: { gap: 4 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { fontFamily: fontFamily.medium, fontSize: 12.5 },
  value: { flexShrink: 1, fontSize: 13.5, textAlign: 'right' },
  editBlock: { gap: 6 },
  navCard: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14 },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15 },
  rowSlot: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  navLabel: { flex: 1, fontFamily: fontFamily.medium, fontSize: 14, lineHeight: 20, includeFontPadding: false },
  divider: { height: StyleSheet.hairlineWidth },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  backIcon: { width: 18, height: 20, alignItems: 'center', justifyContent: 'center' },
  backLabel: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 20 },
  heading: { fontFamily: fontFamily.semibold, fontSize: 15 },
  panelHeader: { gap: 10 },
  event: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 9, gap: 3 },
  eventTitle: { fontFamily: fontFamily.medium, fontSize: 13.5 },
  eventMeta: { fontSize: 11.5 },
});
