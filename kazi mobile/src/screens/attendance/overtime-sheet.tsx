import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { OptionSheet } from '@/components/ui/option-sheet';
import { TextField } from '@/components/ui/text-field';
import { fontFamily, tabularNums } from '@/theme';
import { useTheme } from '@/theme/theme-provider';
import { dayLabelOf, nepalToday, shiftDate } from '@/data/attendance/live-shared';
import {
  OT_REASONS,
  defaultUntil,
  fmtMinutes,
  fromMinutes,
  overtimeNotSetUp,
  overtimeProblem,
  reasonLabel,
  requestState,
  requestsNotSetUp,
  toMinutes,
  type OvertimeDay,
  type OvertimeRequest,
  type RequestStateName,
} from '@/data/attendance/overtime';
import { useOvertimeActions, useOvertimeDays, useOvertimeRequests, useWorkShift } from '@/data/attendance/overtime-hooks';
import { DEFAULT_SHIFT } from '@/data/attendance/work-rules';

export interface OvertimePerson {
  /** `people.id`. */
  id: string;
  name: string;
  role?: string;
}

export interface OvertimeSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The signed-in person's `people.id`; undefined when the profile could not be found. */
  me: string | undefined;
  /** Tier 2 or above with Attendance, as the database says: approves for anyone and decides requests. */
  canManage: boolean;
  /** The directory, for an approver to choose who. Staff only ever act for themselves. */
  people: OvertimePerson[];
}

const STATE: Record<RequestStateName, { label: string; bg: 'warningWash' | 'accentWash' | 'dangerWash' | 'draftWash'; fg: 'warningWashText' | 'accentWashText' | 'dangerWashText' | 'draftWashText' }> = {
  waiting: { label: 'Waiting', bg: 'warningWash', fg: 'warningWashText' },
  approved: { label: 'Approved', bg: 'accentWash', fg: 'accentWashText' },
  declined: { label: 'Declined', bg: 'dangerWash', fg: 'dangerWashText' },
  late: { label: 'Not approved in time', bg: 'draftWash', fg: 'draftWashText' },
};

function StateTag({ state }: { state: RequestStateName }) {
  const theme = useTheme();
  const tone = STATE[state];
  return (
    <View style={[styles.tag, { backgroundColor: theme[tone.bg] }]}>
      <Text style={[styles.tagLabel, { color: theme[tone.fg] }]}>{tone.label}</Text>
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  const theme = useTheme();
  return <Text style={[styles.sectionTitle, { color: theme.textSecondary }]}>{children}</Text>;
}

function Hint({ children }: { children: string }) {
  const theme = useTheme();
  return <Text style={[styles.hint, { color: theme.textSecondary }]}>{children}</Text>;
}

/** One time, moved a quarter of an hour at a time: nothing to type, and nothing that is not a time. */
function TimeStepper({ label, value, onChange }: { label: string; value: string; onChange: (hhmm: string) => void }) {
  const theme = useTheme();
  const move = (by: number) => onChange(fromMinutes(toMinutes(value) + by));
  return (
    <View style={styles.timeCol}>
      <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>{label}</Text>
      <View style={[styles.stepper, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
        <Pressable onPress={() => move(-15)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${label}: 15 minutes earlier`} style={styles.stepperButton}>
          <Icon name="minus" size={17} color={theme.textPrimary} />
        </Pressable>
        <Text style={[styles.timeValue, tabularNums, { color: theme.textPrimary }]} accessibilityLabel={`${label} ${value}`}>
          {value}
        </Text>
        <Pressable onPress={() => move(15)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${label}: 15 minutes later`} style={styles.stepperButton}>
          <Icon name="plus" size={17} color={theme.textPrimary} />
        </Pressable>
      </View>
    </View>
  );
}

/** ‹ Wed 5 Nov › — the day the overtime is for. */
function DayStepper({ date, canBack, onChange }: { date: string; canBack: boolean; onChange: (iso: string) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.dayCol}>
      <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Day</Text>
      <View style={[styles.stepper, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
        <Pressable
          onPress={() => onChange(shiftDate(date, -1))}
          disabled={!canBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="The day before"
          style={[styles.stepperButton, !canBack && styles.off]}
        >
          <Icon name="chevron-left" size={18} color={theme.textPrimary} />
        </Pressable>
        <Text style={[styles.dayValue, { color: theme.textPrimary }]} numberOfLines={1}>
          {dayLabelOf(date)}
        </Text>
        <Pressable onPress={() => onChange(shiftDate(date, 1))} hitSlop={8} accessibilityRole="button" accessibilityLabel="The day after" style={styles.stepperButton}>
          <Icon name="chevron-right" size={18} color={theme.textPrimary} />
        </Pressable>
      </View>
    </View>
  );
}

/** A line in a list: who and when on the left, what can be done about it on the right. */
function Line({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.line, { borderColor: theme.border }]}>
      <View style={styles.lineText}>
        <Text style={[styles.lineTitle, { color: theme.textPrimary }]}>{title}</Text>
        {children}
      </View>
      {actions ? <View style={styles.lineActions}>{actions}</View> : null}
    </View>
  );
}

function LineMeta({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <Text style={[styles.lineMeta, { color: theme.textSecondary }]}>{children}</Text>;
}

/** A small action next to a line. `sure` is the two-press confirm ("Remove" then "Remove it?"). */
function MiniButton({ label, onPress, tone = 'plain', disabled }: { label: string; onPress: () => void; tone?: 'plain' | 'go' | 'sure'; disabled?: boolean }) {
  const theme = useTheme();
  const bg = tone === 'go' ? theme.accent : tone === 'sure' ? theme.dangerWash : 'transparent';
  const fg = tone === 'go' ? theme.accentText : tone === 'sure' ? theme.dangerWashText : theme.textPrimary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[styles.mini, { backgroundColor: bg, borderColor: tone === 'go' ? theme.accent : theme.borderStrong }, disabled && styles.off]}
    >
      <Text style={[styles.miniLabel, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

/** A list that stays out of the way until it is asked for ("Earlier (3)"). */
function Earlier({ count, children }: { count: number; children: ReactNode }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.earlier}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.earlierHead}>
        <Text style={[styles.earlierLabel, { color: theme.textSecondary }]}>Earlier ({count})</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={theme.textSecondary} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

/**
 * Overtime, on a phone: asked for and approved before the person clocks in, and only the time inside the approved window (after their own
 * shift ends) ever counts. The website's Overtime dialog.
 *
 *   A person     asks for themselves (day, from, until, why), sees where each request stands (waiting, approved, declined), withdraws one
 *                that is waiting, and asks again after a decline.
 *   An approver  sees the requests waiting and approves or declines each, and can still approve anyone for a day without a request.
 *                Approving a request is an approval like any other: a request is "approved" because an approval exists for that person
 *                and day (`requestState`).
 *
 * The database refuses a request or an approval once the person has clocked in that day, and a request for a day that has passed; the
 * sheet says so in a sentence. A table that is not there yet reads as "not switched on".
 *
 * The two times are the OVERTIME only, never the whole day: the database counts nothing before the person's own shift ends. So the sheet
 * says so, shows that person's normal day for the chosen day (asked of the database, so it is what is counted), starts the window where
 * that day ends, warns when the window starts inside it, and refuses one that ends before it.
 */
export function OvertimeSheet({ visible, onClose, me, canManage, people }: OvertimeSheetProps) {
  const theme = useTheme();
  const today = nepalToday();

  const days = useOvertimeDays(canManage, me, visible);
  const asks = useOvertimeRequests(canManage, me, visible);
  const act = useOvertimeActions();

  const [personId, setPersonId] = useState(canManage ? '' : (me ?? ''));
  const [day, setDay] = useState(today);
  const [reason, setReason] = useState<string>('other');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [sure, setSure] = useState<string | null>(null);
  const [declining, setDeclining] = useState<{ id: string; note: string } | null>(null);
  const [picking, setPicking] = useState(false);
  // The times the person has set themselves; null until they do, and then the window follows the end of their normal day.
  const [typed, setTyped] = useState<{ from: string; until: string } | null>(null);
  const working = useRef(false);

  // Each time the sheet opens it starts fresh, on the person themselves for staff. Done during render so the first paint is already right.
  const openKey = visible ? `open:${me ?? ''}:${canManage}` : 'closed';
  const [seededFor, setSeededFor] = useState(openKey);
  if (seededFor !== openKey) {
    setSeededFor(openKey);
    if (visible) {
      setTyped(null);
      setPersonId(canManage ? '' : (me ?? ''));
      setDay(nepalToday());
      setReason('other');
      setNote('');
      setError('');
      setDone('');
      setSure(null);
      setDeclining(null);
    }
  }

  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? (id === me ? 'You' : 'Someone');

  // Their normal day on the chosen day: the memo's hours at once, then what the database says (the hours it counts overtime after).
  const shiftQuery = useWorkShift(personId || undefined, day, visible);
  const shift = shiftQuery.data
    ? { start: shiftQuery.data.start, end: shiftQuery.data.end, source: 'database' as const }
    : { start: DEFAULT_SHIFT.start as string, end: DEFAULT_SHIFT.end as string, source: 'default' as const };

  // The window starts where that normal day ends, until the person sets their own times.
  const from = typed?.from ?? shift.end;
  const until = typed?.until ?? defaultUntil(shift.end);

  const approvals: OvertimeDay[] = useMemo(() => days.data ?? [], [days.data]);
  const requests: OvertimeRequest[] = useMemo(() => asks.data ?? [], [asks.data]);

  const unavailable = days.isError && overtimeNotSetUp(days.error);
  const asksUnavailable = asks.isError && requestsNotSetUp(asks.error);
  const listed = !days.isPending && !days.isError;
  const asksReady = !asks.isPending && !asks.isError;
  const busy = act.approve.isPending || act.ask.isPending || act.decline.isPending || act.withdraw.isPending || act.remove.isPending;

  const clearMsg = () => {
    setError('');
    setDone('');
  };

  const sortByDay = <T extends { date: string }>(rows: T[], dir: 1 | -1) => [...rows].sort((a, b) => dir * a.date.localeCompare(b.date));
  const coming = sortByDay(approvals.filter((a) => a.date >= today), 1);
  const past = sortByDay(approvals.filter((a) => a.date < today), -1);
  const waiting = sortByDay(
    requests.filter((r) => requestState(r, approvals, today).state === 'waiting'),
    1,
  );

  // Everything one person has asked for or been given (a person's own list).
  const items = [
    ...requests.map((r) => {
      const { state, approval } = requestState(r, approvals, today);
      return { key: `r${r.id}`, request: r as OvertimeRequest | null, approval: approval as OvertimeDay | null, date: r.date, state };
    }),
    ...approvals
      .filter((a) => !requests.some((r) => r.personId === a.personId && r.date === a.date))
      .map((a) => ({ key: `a${a.id}`, request: null as OvertimeRequest | null, approval: a as OvertimeDay | null, date: a.date, state: 'approved' as RequestStateName })),
  ];
  const myComing = sortByDay(items.filter((i) => i.date >= today), 1);
  const myPast = sortByDay(items.filter((i) => i.date < today), -1);

  const counted = (o: OvertimeDay, isPast: boolean) =>
    isPast || (o.date === today && o.clockedOut) ? ` · ${o.minutes > 0 ? `${fmtMinutes(o.minutes)} counted` : 'none counted'}` : '';

  async function run(work: () => Promise<void>, message: string, self = false) {
    if (working.current || busy) return;
    working.current = true;
    clearMsg();
    try {
      await work();
      setDone(message);
    } catch (err) {
      console.warn('Overtime was not saved:', err);
      setError(overtimeProblem(err, { self }));
    } finally {
      working.current = false;
    }
  }

  function submit() {
    if (!listed) return;
    if (!personId) return setError(canManage ? 'Choose the person.' : 'Your profile could not be found, so nothing can be asked for.');
    if (!canManage && day < today) return setError('Choose today or a coming day.');
    if (toMinutes(until) <= toMinutes(from)) return setError('The end time has to be after the start time.');
    // Overtime is only the time after the normal day: a window that ends before it does could never count (asked of the database, so it is not a guess).
    if (shift.source === 'database' && toMinutes(until) <= toMinutes(shift.end)) {
      return setError(`${canManage ? `${nameOf(personId)}'s` : 'Your'} normal day ends at ${shift.end}, and only the time after it counts as overtime. Choose an end time after that.`);
    }
    const input = { personId, date: day, from, until, reason, note: note.trim() };
    if (canManage) {
      void run(async () => { await act.approve.mutateAsync(input); setNote(''); }, `Approved ${nameOf(personId)} for ${dayLabelOf(day)}, ${from} to ${until}.`);
    } else {
      void run(
        async () => { await act.ask.mutateAsync(input); setNote(''); },
        `Asked for ${dayLabelOf(day)}, ${from} to ${until}. It counts only once it is approved, before you clock in.`,
        true,
      );
    }
  }

  const approveRequest = (r: OvertimeRequest) =>
    void run(
      () => act.approve.mutateAsync({ personId: r.personId, date: r.date, from: r.from, until: r.until, reason: r.reason, note: r.note }),
      `Approved ${nameOf(r.personId)} for ${dayLabelOf(r.date)}, ${r.from} to ${r.until}.`,
    );

  function decline() {
    if (!declining) return;
    const r = requests.find((x) => x.id === declining.id);
    const { id, note: why } = declining;
    void run(async () => { await act.decline.mutateAsync({ id, note: why }); setDeclining(null); }, `Declined ${r ? `${nameOf(r.personId)}'s request for ${dayLabelOf(r.date)}` : 'the request'}.`);
  }

  function removeIt(o: OvertimeDay) {
    if (sure !== `a${o.id}`) return setSure(`a${o.id}`);
    setSure(null);
    void run(() => act.remove.mutateAsync(o.id), `Removed the overtime for ${nameOf(o.personId)} on ${dayLabelOf(o.date)}.`);
  }

  function withdraw(r: OvertimeRequest) {
    if (sure !== `r${r.id}`) return setSure(`r${r.id}`);
    setSure(null);
    void run(() => act.withdraw.mutateAsync(r.id), `Withdrew the request for ${dayLabelOf(r.date)}.`, true);
  }

  // Ask again after a decline: the same words in the form, ready to send.
  function again(r: OvertimeRequest) {
    setTyped({ from: r.from, until: r.until });
    setDay(r.date >= today ? r.date : today);
    setReason(r.reason);
    setNote(r.note);
    clearMsg();
  }

  const approvalLine = (o: OvertimeDay) => (
    <Line
      key={o.id}
      title={nameOf(o.personId)}
      actions={
        canManage ? <MiniButton label={sure === `a${o.id}` ? 'Remove it?' : 'Remove'} tone={sure === `a${o.id}` ? 'sure' : 'plain'} onPress={() => removeIt(o)} disabled={busy} /> : null
      }
    >
      <LineMeta>
        {dayLabelOf(o.date)} · {o.from} to {o.until} · {reasonLabel(o.reason)}
        {counted(o, o.date < today)}
      </LineMeta>
    </Line>
  );

  const waitingLine = (r: OvertimeRequest) => {
    const writing = declining?.id === r.id ? declining : null;
    const deciding = writing !== null;
    return (
      <View key={r.id} style={styles.waitingBlock}>
        <Line
          title={nameOf(r.personId)}
          actions={
            deciding ? (
              <>
                <MiniButton label="Decline" tone="sure" onPress={decline} disabled={busy} />
                <MiniButton label="Keep" onPress={() => setDeclining(null)} />
              </>
            ) : (
              <>
                <MiniButton label="Approve" tone="go" onPress={() => approveRequest(r)} disabled={busy} />
                <MiniButton label="Decline" onPress={() => setDeclining({ id: r.id, note: '' })} disabled={busy} />
              </>
            )
          }
        >
          <LineMeta>
            {dayLabelOf(r.date)} · {r.from} to {r.until} · {reasonLabel(r.reason)}
            {r.note ? ` · “${r.note}”` : ''}
          </LineMeta>
        </Line>
        {writing ? <TextField value={writing.note} onChangeText={(t) => setDeclining({ id: r.id, note: t.slice(0, 280) })} placeholder="Say why (optional)" autoCapitalize="sentences" compact /> : null}
      </View>
    );
  };

  const myLine = (i: (typeof items)[number]) => {
    const r = i.request;
    const a = i.approval;
    const times = a ? `${a.from} to ${a.until}` : r ? `${r.from} to ${r.until}` : '';
    const why = reasonLabel((a ?? r)?.reason ?? 'other');
    return (
      <Line
        key={i.key}
        title={`${dayLabelOf(i.date)} · ${times}`}
        actions={
          r && i.state === 'waiting' ? (
            <MiniButton label={sure === `r${r.id}` ? 'Withdraw it?' : 'Withdraw'} tone={sure === `r${r.id}` ? 'sure' : 'plain'} onPress={() => withdraw(r)} disabled={busy} />
          ) : r && (i.state === 'declined' || i.state === 'late') && i.date >= today ? (
            <MiniButton label="Ask again" onPress={() => again(r)} />
          ) : null
        }
      >
        <View style={styles.tagRow}>
          <StateTag state={i.state} />
          <LineMeta>
            {why}
            {i.state === 'approved' && a ? counted(a, i.date < today) : ''}
            {i.state === 'declined' && r?.decisionNote ? ` · “${r.decisionNote}”` : ''}
            {i.state === 'late' ? ' · The day passed before anyone approved it.' : ''}
          </LineMeta>
        </View>
      </Line>
    );
  };

  const canAsk = !canManage && asksReady && !!me;
  const showForm = canManage || canAsk;

  // What the two times mean, said next to them: only the time after the person's normal day ends is overtime, never the day itself.
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const whose = canManage ? (personId ? `${nameOf(personId)}'s` : "the person's") : 'your';
  const onDay = dayLabelOf(day);
  const hint: { tone: '' | 'warn' | 'bad'; text: string } = !personId
    ? { tone: '', text: "Only the time after the person's normal day ends counts as overtime, not the normal day itself." }
    : toMinutes(until) <= toMinutes(shift.end)
      ? { tone: 'bad', text: `This ends at ${until}, before ${whose} normal day does (${shift.start} to ${shift.end} on ${onDay}), so none of it would count.` }
      : toMinutes(from) < toMinutes(shift.end)
        ? { tone: 'warn', text: `${cap(whose)} normal day on ${onDay} is ${shift.start} to ${shift.end}. This starts at ${from}, inside it, so only the time after ${shift.end} will count.` }
        : { tone: '', text: `${cap(whose)} normal day on ${onDay} is ${shift.start} to ${shift.end}. Only the time after ${shift.end} counts as overtime, not the normal day itself.` };
  const hintBg = hint.tone === 'bad' ? theme.dangerWash : hint.tone === 'warn' ? theme.warningWash : theme.draftWash;
  const hintFg = hint.tone === 'bad' ? theme.dangerWashText : hint.tone === 'warn' ? theme.warningWashText : theme.draftWashText;

  const options = people.map((p) => ({ id: p.id, label: p.name, hint: p.role || undefined }));

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Overtime" maxHeight={720}>
      <View style={styles.wrap}>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          {canManage
            ? 'Approve it before the person clocks in. Only the extra time after their normal day, inside the window you set, counts.'
            : 'Ask for it before you clock in. It counts only once it is approved, and only the extra time after your normal day.'}
        </Text>

        {!canManage && !me ? (
          <Hint>Your profile could not be found, so nothing can be asked for.</Hint>
        ) : unavailable ? (
          <Hint>Overtime is not switched on in the database yet (it needs migration 0064), so there is nothing to show or approve.</Hint>
        ) : (
          <>
            {canManage && listed && asksReady && waiting.length > 0 ? (
              <View style={styles.block}>
                <SectionTitle>{`Waiting for a decision (${waiting.length})`}</SectionTitle>
                {waiting.map(waitingLine)}
              </View>
            ) : null}

            {canManage && listed && asks.isError && !asksUnavailable ? (
              <Hint>The requests could not be loaded. Close this and open it again to retry.</Hint>
            ) : null}

            {canManage && waiting.length > 0 ? <SectionTitle>Or approve it yourself</SectionTitle> : null}

            {showForm ? (
              <View style={styles.form}>
                {canManage ? (
                  <View style={styles.field}>
                    <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Person</Text>
                    <Pressable
                      onPress={() => setPicking(true)}
                      accessibilityRole="button"
                      accessibilityLabel={`Person: ${personId ? nameOf(personId) : 'not chosen'}`}
                      style={[styles.pick, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}
                    >
                      <Text style={[styles.pickValue, { color: personId ? theme.textPrimary : theme.textSecondary }]} numberOfLines={1}>
                        {personId ? nameOf(personId) : 'Choose the person'}
                      </Text>
                      <Icon name="chevron-down" size={16} color={theme.textSecondary} />
                    </Pressable>
                  </View>
                ) : null}

                <DayStepper
                  date={day}
                  canBack={canManage || day > today}
                  onChange={(iso) => {
                    setDay(iso);
                    setTyped(null);
                    clearMsg();
                  }}
                />

                <View style={styles.timeRow}>
                  <TimeStepper label="Overtime from" value={from} onChange={(v) => { setTyped({ from: v, until }); clearMsg(); }} />
                  <TimeStepper label="Overtime until" value={until} onChange={(v) => { setTyped({ from, until: v }); clearMsg(); }} />
                </View>
                <View style={[styles.hintBox, { backgroundColor: hintBg }]} accessibilityRole="text">
                  <Text style={[styles.hintBoxText, { color: hintFg }]}>{hint.text}</Text>
                </View>

                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>Why it is needed</Text>
                  <View style={styles.chipRow}>
                    {OT_REASONS.map((r) => {
                      const on = reason === r.value;
                      return (
                        <Pressable
                          key={r.value}
                          onPress={() => setReason(r.value)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          style={[styles.chip, { backgroundColor: on ? theme.accentWash : 'transparent', borderColor: on ? theme.accent : theme.border }]}
                        >
                          <Text style={[styles.chipLabel, { color: on ? theme.accentWashText : theme.textSecondary }]}>{r.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <TextField label="Note" value={note} onChangeText={(t) => setNote(t.slice(0, 280))} placeholder="Optional" autoCapitalize="sentences" />

                {error ? (
                  <Text style={[styles.message, { color: theme.dangerWashText, backgroundColor: theme.dangerWash }]} accessibilityRole="alert">{error}</Text>
                ) : done ? (
                  <Text style={[styles.message, { color: theme.accentWashText, backgroundColor: theme.accentWash }]} accessibilityRole="text">{done}</Text>
                ) : null}

                <Button
                  label={canManage ? (busy ? 'Approving…' : 'Approve overtime') : busy ? 'Asking…' : 'Ask for overtime'}
                  onPress={submit}
                  disabled={busy || !listed}
                  fullWidth
                />
              </View>
            ) : null}

            {!showForm && (error || done) ? (
              <Text style={[styles.message, error ? { color: theme.dangerWashText, backgroundColor: theme.dangerWash } : { color: theme.accentWashText, backgroundColor: theme.accentWash }]}>{error || done}</Text>
            ) : null}

            {!canManage && asksUnavailable ? (
              <Hint>Asking for overtime is not switched on in the database yet (it needs migration 0065). An approver can still approve it for you.</Hint>
            ) : null}
            {!canManage && asks.isError && !asksUnavailable ? <Hint>Your requests could not be loaded. Close this and open it again to retry.</Hint> : null}

            {!listed ? (
              days.isError ? (
                <Hint>{`The list could not be loaded, so nothing can be ${canManage ? 'approved' : 'asked for'} yet. Close this and open it again to retry.`}</Hint>
              ) : (
                <View style={styles.pending}>
                  <ActivityIndicator color={theme.accent} />
                </View>
              )
            ) : canManage ? (
              <View style={styles.block}>
                <SectionTitle>{coming.length ? 'Approved: today and coming up' : 'Nothing approved ahead'}</SectionTitle>
                {coming.length > 0 ? coming.map(approvalLine) : <Hint>Approve it above, or from a request, before the person clocks in.</Hint>}
              </View>
            ) : (
              <View style={styles.block}>
                <SectionTitle>{myComing.length ? 'Your requests: today and coming up' : 'Nothing asked for or approved ahead'}</SectionTitle>
                {myComing.length > 0 ? myComing.map(myLine) : <Hint>{canAsk ? 'Ask for it above, before you clock in.' : 'No overtime is approved.'}</Hint>}
              </View>
            )}

            {listed && canManage && past.length > 0 ? <Earlier count={past.length}>{past.map(approvalLine)}</Earlier> : null}
            {listed && !canManage && myPast.length > 0 ? <Earlier count={myPast.length}>{myPast.map(myLine)}</Earlier> : null}
          </>
        )}
      </View>

      <OptionSheet
        visible={picking}
        onClose={() => setPicking(false)}
        title="Who is it for?"
        options={options}
        active={personId}
        onSelect={(id) => {
          setPersonId(id);
          setTyped(null);
          clearMsg();
        }}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  subtitle: { fontFamily: fontFamily.medium, fontSize: 11.5, lineHeight: 16, marginTop: -12 },
  block: { gap: 8 },
  form: { gap: 12 },
  field: { gap: 6 },
  fieldLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  sectionTitle: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
  hint: { fontFamily: fontFamily.medium, fontSize: 12, lineHeight: 17 },
  pending: { paddingVertical: 24, alignItems: 'center' },
  off: { opacity: 0.4 },
  dayCol: { gap: 6 },
  timeRow: { flexDirection: 'row', gap: 10 },
  timeCol: { flex: 1, gap: 6 },
  stepper: { flexDirection: 'row', alignItems: 'center', height: 46, borderRadius: 13, borderWidth: 1, paddingHorizontal: 6 },
  stepperButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  timeValue: { flex: 1, textAlign: 'center', fontFamily: fontFamily.semibold, fontSize: 17 },
  dayValue: { flex: 1, textAlign: 'center', fontFamily: fontFamily.semibold, fontSize: 14.5 },
  pick: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 46, borderRadius: 13, borderWidth: 1, paddingHorizontal: 14, gap: 8 },
  pickValue: { flex: 1, fontFamily: fontFamily.medium, fontSize: 14.5 },
  hintBox: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  hintBoxText: { fontFamily: fontFamily.medium, fontSize: 12, lineHeight: 17 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { height: 32, paddingHorizontal: 11, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipLabel: { fontFamily: fontFamily.semibold, fontSize: 12 },
  message: { fontFamily: fontFamily.medium, fontSize: 12.5, lineHeight: 18, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth },
  lineText: { flex: 1, gap: 3 },
  lineTitle: { fontFamily: fontFamily.semibold, fontSize: 13.5 },
  lineMeta: { fontFamily: fontFamily.medium, fontSize: 12, lineHeight: 16 },
  lineActions: { gap: 6, alignItems: 'flex-end' },
  waitingBlock: { gap: 8 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  tag: { borderRadius: 999, paddingHorizontal: 8, height: 20, alignItems: 'center', justifyContent: 'center' },
  tagLabel: { fontFamily: fontFamily.semibold, fontSize: 11 },
  mini: { minWidth: 84, height: 34, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  miniLabel: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
  earlier: { gap: 6 },
  earlierHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  earlierLabel: { fontFamily: fontFamily.semibold, fontSize: 12.5 },
});
