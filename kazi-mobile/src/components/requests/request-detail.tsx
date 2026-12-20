import * as Clipboard from 'expo-clipboard';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import type { ActionPlan, RequestAction } from '@/data/requests/actions';
import { addressLines, addressText } from '@/data/requests/address';
import { displayWebsite, mailtoUrl, telUrl, webUrl } from '@/data/requests/contact';
import { DASHBOARD_HOST, DASHBOARD_URL } from '@/data/requests/dashboard';
import { kindBadge, statusLabel, statusTone, stateNote } from '@/data/requests/labels';
import { describeSpecs, hasDetails } from '@/data/requests/specs';
import { buildTimeline } from '@/data/requests/timeline';
import type { OutreachRequest } from '@/data/requests/types';
import { isoDay, useDateText } from '@/lib/date-display';
import { fontFamily, radii } from '@/theme';
import { useTheme } from '@/theme/theme-provider';
import { formatRelativeTime } from '@/utils/format-date';

import { RequestBadge, StatusChip } from './request-badge';
import { CloseButton, ContactRow, InfoNote, SectionLabel, type Notice } from './request-parts';

export interface RequestDetailProps {
  request: OutreachRequest;
  /** What the person may do about it (`planActions`). */
  plan: ActionPlan;
  /** The action that is running, if one is: every button waits and that one shows a spinner. */
  busy: RequestAction | null;
  nameOf: (id: string) => string | null;
  onAction: (action: RequestAction) => void;
  /** Tells the person how a link or the copy went (the sheet pins it above the content, where it cannot scroll away). */
  onNotice: (notice: Notice) => void;
  onClose: () => void;
}

/** The text on each action's button. */
function actionLabel(action: RequestAction, request: OutreachRequest): string {
  switch (action) {
    case 'assign':
      return "I'll prepare this quote";
    case 'accept':
      return 'Accept sample';
    case 'decline':
      return 'Decline';
    case 'dismiss':
      return 'Dismiss';
    case 'enter_address':
      return request.status === 'needs_attention' ? 'Enter address' : 'Enter address yourself';
    case 'mark_posted':
      return 'Mark as posted';
  }
}

/**
 * How a button looks: the first action is the main one (filled), except "Enter address yourself", which is an alternative to waiting for their
 * reply and so stays quiet. Declining is outlined in the warning colour; dismissing is plain text.
 */
function buttonVariant(action: RequestAction, primary: boolean, request: OutreachRequest): 'primary' | 'secondary' | 'dangerOutline' | 'ghost' {
  if (primary) return action === 'enter_address' && request.status !== 'needs_attention' ? 'secondary' : 'primary';
  if (action === 'decline') return 'dangerOutline';
  if (action === 'dismiss') return 'ghost';
  return 'secondary';
}

/** "4 Mar, 9:30" in the calendar the person chose. */
function whenText(iso: string | null, dateText: (iso: string) => string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${dateText(isoDay(iso))}, ${time}`;
}

/**
 * Everything the sheet shows about one request: who and what it is, who they are, what they said and want, where the sample goes, the
 * buttons for what can be done next, and a short history. Everything the prospect wrote is drawn as plain text.
 */
export function RequestDetail({ request, plan, busy, nameOf, onAction, onNotice, onClose }: RequestDetailProps) {
  const theme = useTheme();
  const dateText = useDateText();

  const badge = kindBadge(request.kind);
  const who = request.company || request.contactName || request.contactEmail || 'Unknown sender';
  const status = { label: statusLabel(request.kind, request.status), tone: statusTone(request.kind, request.status) };
  const received = request.createdAt ? `Received ${formatRelativeTime(new Date(request.createdAt))}` : '';

  const openUrl = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      onNotice({ tone: 'bad', text: "Couldn't open that link on this phone." });
    }
  };

  const copyAddress = async () => {
    try {
      await Clipboard.setStringAsync(addressText(request.delivery, request.deliverySource));
      onNotice({ tone: 'ok', text: 'Address copied.' });
    } catch {
      onNotice({ tone: 'bad', text: "Couldn't copy the address." });
    }
  };

  // ---- contact
  const emailLink = mailtoUrl(request.contactEmail);
  const phoneLink = telUrl(request.contactPhone);
  const siteLink = webUrl(request.website);
  const hasContact = !!(request.contactName || request.contactEmail || request.contactPhone || request.website);

  // ---- what they want
  const specs = describeSpecs(request.specs);
  const details = hasDetails(request.summary, request.specs);

  // ---- where it goes
  const delivery = request.delivery;
  const deliveryPhoneLink = delivery ? telUrl(delivery.phone) : null;

  // ---- where it stands
  const assignee = (request.assignedTo ? nameOf(request.assignedTo) : null) ?? (request.assignedName || null);
  const note = request.status === 'new' ? null : stateNote(request, assignee);
  const timeline = buildTimeline(request, nameOf);
  const dashboardHint = request.kind === 'quote' && (request.status === 'new' || request.status === 'preparing');

  const [main, ...others] = plan.actions;

  const actionButton = (action: RequestAction, primary: boolean) => (
    <Button
      key={action}
      label={actionLabel(action, request)}
      variant={buttonVariant(action, primary, request)}
      loading={busy === action}
      // The one that is running shows its spinner in its own colour (loading already ignores taps); the others wait, greyed.
      disabled={busy !== null && busy !== action}
      onPress={() => onAction(action)}
      fullWidth={primary}
      style={primary ? undefined : styles.otherAction}
    />
  );

  return (
    <View style={styles.root}>
      {/* ---------- who and what */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.badges}>
            <RequestBadge badge={badge} />
            <StatusChip label={status.label} tone={status.tone} />
          </View>
          <CloseButton onPress={onClose} />
        </View>
        <Text accessibilityRole="header" selectable style={[styles.company, { color: theme.textPrimary }]}>
          {who}
        </Text>
        {received ? <Text style={[styles.received, { color: theme.textSecondary }]}>{received}</Text> : null}
      </View>

      {plan.readOnly === 'permission' ? (
        <InfoNote icon="lock">View only. You need Billing edit access to act on this request.</InfoNote>
      ) : null}
      {note ? <InfoNote>{note}</InfoNote> : null}

      {/* ---------- who they are */}
      {hasContact ? (
        <View style={styles.section}>
          <SectionLabel>Contact</SectionLabel>
          {request.contactName ? <ContactRow icon="user" label="Name" value={request.contactName} /> : null}
          {request.contactEmail ? (
            <ContactRow icon="mail" label="Email" value={request.contactEmail} onPress={emailLink ? () => void openUrl(emailLink) : undefined} />
          ) : null}
          {request.contactPhone ? (
            <ContactRow icon="phone" label="Phone" value={request.contactPhone} onPress={phoneLink ? () => void openUrl(phoneLink) : undefined} />
          ) : null}
          {request.website ? (
            <ContactRow
              icon="globe"
              label="Website"
              value={displayWebsite(request.website) || request.website}
              onPress={siteLink ? () => void openUrl(siteLink) : undefined}
            />
          ) : null}
        </View>
      ) : null}

      {/* ---------- what they said */}
      <View style={styles.section}>
        <SectionLabel>What they said</SectionLabel>
        <View style={[styles.quote, { backgroundColor: theme.draftWash, borderLeftColor: theme.accent }]}>
          <Text selectable style={[styles.quoteText, { color: request.replyExcerpt ? theme.textPrimary : theme.textSecondary }]}>
            {request.replyExcerpt || 'Nothing was kept from their reply.'}
          </Text>
        </View>
        {request.reason ? (
          <Text selectable style={[styles.caption, { color: theme.textSecondary }]}>
            {request.reason}
          </Text>
        ) : null}
      </View>

      {/* ---------- what they want */}
      <View style={styles.section}>
        <SectionLabel>What they want</SectionLabel>
        {details ? (
          <View style={styles.wants}>
            {request.summary ? (
              <Text selectable style={[styles.body, { color: theme.textPrimary }]}>
                {request.summary}
              </Text>
            ) : null}
            {specs.items.length > 0 ? (
              <View style={styles.items}>
                {specs.items.map((item, i) => (
                  <View key={`${i}-${item.title}`} style={styles.item}>
                    <View style={[styles.bullet, { backgroundColor: theme.accent }]} />
                    <View style={styles.itemText}>
                      <Text selectable style={[styles.itemTitle, { color: theme.textPrimary }]}>
                        {item.title}
                      </Text>
                      {item.note ? (
                        <Text selectable style={[styles.caption, { color: theme.textSecondary }]}>
                          {item.note}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ))}
                {specs.hiddenItems > 0 ? (
                  <Text style={[styles.caption, { color: theme.textSecondary }]}>
                    and {specs.hiddenItems} more {specs.hiddenItems === 1 ? 'item' : 'items'}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {specs.facts.length > 0 ? (
              <View style={[styles.facts, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                {specs.facts.map((fact, i) => (
                  <View key={fact.label} style={[styles.fact, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
                    <Text style={[styles.factLabel, { color: theme.textSecondary }]}>{fact.label}</Text>
                    <Text selectable style={[styles.factValue, { color: theme.textPrimary }]}>
                      {fact.value}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : (
          <Text style={[styles.body, { color: theme.textSecondary }]}>No details yet. They have not said what they want.</Text>
        )}
      </View>

      {/* ---------- where it goes */}
      {delivery ? (
        <View style={styles.section}>
          <SectionLabel>Deliver to</SectionLabel>
          <View style={[styles.address, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {addressLines(delivery, request.deliverySource).map((line, i) => (
              <Text key={`${i}-${line}`} selectable style={[styles.addressLine, { color: theme.textPrimary }, i === 0 && { fontFamily: fontFamily.semibold }]}>
                {line}
              </Text>
            ))}
            {delivery.phone ? (
              <View style={styles.addressPhone}>
                <Icon name="phone" size={13} color={theme.textSecondary} />
                <Text selectable style={[styles.addressLine, { color: theme.textPrimary, flexShrink: 1 }]}>
                  {delivery.phone}
                </Text>
                {deliveryPhoneLink ? (
                  <Pressable
                    onPress={() => void openUrl(deliveryPhoneLink)}
                    accessibilityRole="link"
                    accessibilityLabel={`Call ${delivery.phone}`}
                    hitSlop={8}
                    style={({ pressed }) => [styles.callLink, { opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Text style={[styles.callLabel, { color: theme.accentDeep }]}>Call</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
          <Button label="Copy address" variant="secondary" size="small" onPress={() => void copyAddress()} style={styles.copy} />
        </View>
      ) : null}

      {/* ---------- what can be done */}
      {main ? (
        <View style={styles.actions}>
          {dashboardHint ? <DashboardNote onOpen={() => void openUrl(DASHBOARD_URL)} /> : null}
          {actionButton(main, true)}
          {others.length > 0 ? <View style={styles.otherRow}>{others.map((a) => actionButton(a, false))}</View> : null}
        </View>
      ) : dashboardHint ? (
        <DashboardNote onOpen={() => void openUrl(DASHBOARD_URL)} />
      ) : null}

      {/* ---------- what has happened */}
      {timeline.length > 1 ? (
        <View style={styles.section}>
          <SectionLabel>History</SectionLabel>
          <View style={styles.timeline}>
            {timeline.map((entry, i) => (
              <View key={`${entry.key}-${i}`} style={styles.step}>
                <View style={styles.rail}>
                  <View style={[styles.stepDot, { backgroundColor: theme.accent }]} />
                  {i < timeline.length - 1 ? <View style={[styles.stepLine, { backgroundColor: theme.borderStrong }]} /> : null}
                </View>
                <View style={styles.stepText}>
                  <Text selectable style={[styles.stepLabel, { color: theme.textPrimary }]}>
                    {entry.label}
                  </Text>
                  {entry.detail ? (
                    <Text selectable style={[styles.caption, { color: theme.textSecondary }]}>
                      {entry.detail}
                    </Text>
                  ) : null}
                  {entry.at ? <Text style={[styles.stepWhen, { color: theme.textSecondary }]}>{whenText(entry.at, dateText)}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** A quotation is made and emailed on the web dashboard, not on the phone: say where. */
function DashboardNote({ onOpen }: { onOpen: () => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.dashboard, { backgroundColor: theme.infoWash }]}>
      <Icon name="monitor" size={15} color={theme.infoWashText} />
      <Text style={[styles.dashboardText, { color: theme.infoWashText }]}>
        The quotation itself is made and emailed on the web dashboard, under Billing, Requests.{' '}
        <Text accessibilityRole="link" onPress={onOpen} style={styles.dashboardLink}>
          {DASHBOARD_HOST}
        </Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 20 },
  header: { gap: 8 },
  headerTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  badges: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  company: { fontFamily: fontFamily.bold, fontSize: 21, lineHeight: 21 * 1.2, letterSpacing: -0.01 * 21 },
  received: { fontFamily: fontFamily.medium, fontSize: 12 },

  section: { gap: 8 },
  // A straight bar down the left (a rounded one reads as a bracket), softly rounded on the right.
  quote: { borderLeftWidth: 3, borderRadius: radii.sm, borderTopLeftRadius: 2, borderBottomLeftRadius: 2, paddingHorizontal: 13, paddingVertical: 11 },
  quoteText: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 14 * 1.5 },
  caption: { fontFamily: fontFamily.regular, fontSize: 12, lineHeight: 12 * 1.4 },
  body: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 14 * 1.5 },

  wants: { gap: 12 },
  items: { gap: 10 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  itemText: { flex: 1, minWidth: 0, gap: 2 },
  itemTitle: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 14 * 1.4 },
  facts: { borderRadius: radii.md, borderWidth: 1, overflow: 'hidden' },
  fact: { paddingHorizontal: 13, paddingVertical: 9, gap: 2 },
  factLabel: { fontFamily: fontFamily.medium, fontSize: 11.5 },
  factValue: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 14 * 1.4 },

  address: { borderRadius: radii.md, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, gap: 2 },
  addressLine: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 14 * 1.45 },
  addressPhone: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  callLink: { minHeight: 32, paddingHorizontal: 6, justifyContent: 'center' },
  callLabel: { fontFamily: fontFamily.semibold, fontSize: 13.5 },
  copy: { alignSelf: 'flex-start' },

  actions: { gap: 10 },
  otherRow: { flexDirection: 'row', gap: 10 },
  otherAction: { flex: 1 },
  dashboard: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, borderRadius: radii.md, paddingHorizontal: 13, paddingVertical: 11 },
  dashboardText: { flex: 1, fontFamily: fontFamily.regular, fontSize: 12.5, lineHeight: 12.5 * 1.45 },
  dashboardLink: { fontFamily: fontFamily.semibold, textDecorationLine: 'underline' },

  timeline: { gap: 0 },
  step: { flexDirection: 'row', gap: 12 },
  rail: { width: 10, alignItems: 'center' },
  stepDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  stepLine: { flex: 1, width: StyleSheet.hairlineWidth * 2, marginTop: 4 },
  stepText: { flex: 1, minWidth: 0, gap: 2, paddingBottom: 14 },
  stepLabel: { fontFamily: fontFamily.semibold, fontSize: 13.5, lineHeight: 13.5 * 1.35 },
  stepWhen: { fontFamily: fontFamily.medium, fontSize: 11.5 },
});
