# Edits made on top of the 27 Nov phone build

> **2026-12-02: every edit below is now in the real source** (`kazi mobile/src`), ported from this list and from a module-by-module diff of the
> two bundles. Nothing here needs doing again. The bundle in this folder and these notes are kept only as a record.
> Two choices made while porting: the "tap again" confirms (staff, overtime) are gone for good, so their unused state was deleted; and the
> menus keep their last contents while they slide away through React state, not a ref read while rendering (the lint rule refuses that).

`phone-bundle-2026-11-27.js` is the untouched copy. `phone-bundle-working.js` is that copy plus the
edits below. The same edits still have to be made in the TypeScript source (from the PC, or rebuilt).

## 2026-11-29

### Role icon level with the name (profile sheet)
`src/components/person/person-sheet.tsx`

- Add `style={styles.roleMark}` to the `Pressable` that wraps the role `Icon` in the name row.
- Add to the styles, before `nameRow`:

```ts
// Level with the middle of the name's capitals, which sit below the middle of its line.
roleMark: { top: 1.67 },
```

### No icon animation in the navigation bar
`src/components/tab-bar/custom-tab-bar.tsx`, in `TabCell`

- Removed `style={contentStyle}` from the `Animated.View` around the icon, so there is no dip on press
  and no 1 px lift on selection. The sliding highlight behind the icons is unchanged.
- In real source, also delete what that leaves unused (`contentStyle`, `selected`, `pressed`, the
  `Animated.View` itself and the `onPressOut` handler); keep the `onPressIn` prop call.

### Dashboard cards slide into their page
Card taps pushed the bare tab path (`/production`), which only switches tabs, with no animation. They
now push the existing `/module/<name>` route, which slides in from the right with a back chevron.
Checked on the phone 2026-11-29: Active orders opens the pushed page with a back arrow, back returns.

- `src/data/dashboard/selectors.ts` and `src/screens/dashboard/**`: every `route:` / `router.push()`
  to `/production`, `/tasks`, `/inventory`, `/finance`, `/billing` or `/marketing` gets `/module` in front.
- `src/data/notifications/open-notification.ts`:

```ts
// A module opens as a pushed page, so it slides in; its bare path would only switch tabs.
if (deepLink) router.push(deepLink.replace(/^\/(production|tasks|inventory|finance|billing|marketing)(?=$|[/?#])/, '/module/$1'));
```

Bottom-bar tab switches are still instant (deliberate, see the comment in `(tabs)/_layout.tsx`).

### Order details open in a bottom menu
`src/screens/production/production.tsx` (checked on the phone: open, scroll, Edit order, back)

- The `if (selected) return …` full-screen detail view is gone. The list always renders, plus a
  `BottomSheet` (`visible={!!selected}`, `maxHeight={720}`) placed before `OrderSheet`, so the edit
  form opens on top of it.
- `pinned`: customer, `ref · product`, status pill. Body: `PermissionNotice`,
  `OrderDetail key={order.id}`, then Edit order / Delete (Keep it / Delete for good) in a row.
- `onBackPress` cancels the delete confirmation first. A `lastSelected` ref keeps the content while the
  menu slides away. `useScrollTop('list')`, so opening an order no longer resets the list's scroll.
- New styles: `sheetHead`, `sheetTitle` (semibold 18), `sheetSubtitle` (12.5), `sheetBody` (gap 12),
  `sheetActions` (row, gap 10). `detailContent` and `footerBar` become unused.
- Open point: toasts (with Undo) render under the menu's Modal while it is open.
- Previous state: `phone-bundle-before-order-sheet.js`.

### Order menu: floating buttons and panels (replaces the footer and delete panel described above)
`production.tsx`, `order-sheet.tsx`. Checked on the phone: buttons, edit panel, back, delete pop-up.

- Edit order / Delete float at the bottom of the menu (`BottomSheet` `overlay`, each on a solid backing).
- Edit order is a panel inside the same menu (back row "Order", title, slide in/out like the profile
  menu). `OrderSheet` takes `embedded` to draw only its form; as a separate sheet it is now New order only.
- Delete opens the centred pop-up.

### Confirmation before every delete or remove
New `src/components/ui/ask-confirm.tsx` (`askConfirm(request, onConfirm)` + `ConfirmHost`, mounted
beside `PersonSheet` in the root layout). Exact code: end of `phone-bundle-working.js` and
`patches/patch-confirm-sheet.py`.

Wired to: finance expense, VAT bill, journal entry, bank transaction, order costs; marketing entry; task;
purchase; employee deactivate and overtime remove/withdraw (replace "tap again"); profile photo; new
stock item upload; editor photo and scanned page; tech pack measurement and fabric rows; quotation,
invoice and purchase lines; attached VAT bill and quotation on new forms. Customers, inventory records,
roles, role holders and Reddit emails already asked. Opened on the phone: the VAT bill one and the order one.

### Centred pop-up
`confirm-sheet.tsx`: centred box (max 300 wide, radius 18), centred title and text, a hairline, then
Cancel (accent) and the action (danger text) split by a divider. Applies to every confirmation.
Rollback points: `phone-bundle-before-order-sheet.js`, `phone-bundle-before-confirms.js`.

### Roles icon closes every open menu
Opening a profile from a name inside the order menu stacks two sheets; the role icon closed only the
profile, so Roles & Duties opened behind the order menu.
`bottom-sheet.tsx` now keeps the open sheets and exports `dismissAllSheets()`; `openRoles` in
`person-sheet.tsx` calls it instead of `closePerson()`. Code: `patches/patch-dismiss-sheets.py`.

### No subheading in page headers
`src/components/ui/screen-header.tsx`: the `subtitle` line and its style are gone; every page header,
detail pages included, shows the title only. Screens still pass `subtitle`: in real source, remove the
prop and those arguments.

### Production stage filter looks like Finance's Section bar
`stage-chips.tsx`: `SwitcherButton label="Stage"` plus `OptionSheet`, replacing `FilterChips`.

### No sub text on Jump to
`quick-links.tsx`: "Any page you can open" removed (and the `sub` style). `jump-to.tsx`: rows no longer
pass `subtitle: m.blurb`. More keeps its row descriptions.

### No sub text on More
`more.tsx`: no row passes `subtitle` (account, notifications, settings, modules). This replaces "More
keeps its row descriptions" above. (`patches/patch-more.py` leaves a stray comma after the comment
in the module rows; delete it.)

### "Profile" row at the top of More
`more.tsx`: the first row shows `icon="user"`, title "Profile", in place of the avatar and the person's
name; it still opens their profile. The `Avatar` import becomes unused.

### Profile page
New route `src/app/(app)/profile.tsx` rendering `<PersonSheet page />`; More's Profile row pushes
`/profile`. `person-sheet.tsx` gains `page`: own profile, drawn by `ProfilePage` (ScreenHeader whose
back steps out of a panel first, ScrollView, keyboard inset) in place of `BottomSheet`. Avatars and
names elsewhere still open the menu. Code: `patches/patch-profile-page.py` and the end of the bundle.
Rollback point: `phone-bundle-before-profile-page.js`.

### Menus slide down instead of vanishing (NOT yet checked on the phone)
A screen often clears what a menu is about in the same render that closes it, so the menu emptied (or
returned nothing) before it could slide down.
- `bottom-sheet.tsx` keeps the last `children`, `pinned`, `overlay`, `headerAccessory` and `maxHeight`
  it showed while `visible` and draws those during the closing animation.
- `ledger-entry-sheet.tsx`, marketing `entry-sheet.tsx`, `order-sheet.tsx`, bug `report-sheet.tsx` and
  `detail-sheet.tsx`, `commit-detail-sheet.tsx` keep the last draft / report / commit in a ref before
  their `return null`; `DetailSheet` takes `visible` from the live value.
Code: `patches/patch-close-animation.py`. Rollback point: `phone-bundle-before-close-animation.js`.

## 2026-11-30 (script: `patches/patch-notifications.py`; before it: `phone-bundle-before-bank-ding.js`)

### Notifications header
`src/screens/notifications/notifications.tsx`, `filter-chips.tsx`

- The filter button is a 38x38 button in the header's `rightSlot` (after "Mark all read"), opening the
  same `OptionSheet`. The separate `FilterChips` row is gone; the list's `paddingTop` is 4.

### Finance opens on the Bank tab from a link
`src/screens/finance/finance.tsx`: reads `useLocalSearchParams().tab`; when it is `bank` and the person
may open Bank, `setDrill(null); setTab('bank')`. Used by bank notifications (`/finance?tab=bank`).

Bank transaction notifications themselves need no app code: website migration 0078 writes them to
`mobile_notifications`. (A pop-up card with a sound was built first and removed at the owner's request.)
