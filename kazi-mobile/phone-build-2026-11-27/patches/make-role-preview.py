# Temporary copy only: lets a deep link redraw the app as another position. Reads the database, writes nothing.
import sys,re
src,out=sys.argv[1:3]
b=open(src,encoding='utf-8',newline='').read()
e=b.index('"src/auth/auth-context.tsx");'); s=b.rfind('__d(function',0,e); end=b.index('\n',e); m=b[s:end]
def sub(old,new):
    global m
    assert m.count(old)==1,(m.count(old),old); m=m.replace(old,new)
mm=re.search(r'\},1646,\[([\d,]*)\],',m); lst=mm.group(1).split(','); k=len(lst)
m=m[:mm.start()]+'},1646,[%s,1659,455],'%mm.group(1)+m[mm.end():]
sub('var profile = (0, _react.useMemo)(() => toProfile(session), [session]);','''var [preview, setPreview] = (0, _react.useState)(null);
    (0, _react.useEffect)(() => {
      var Linking = require(_dependencyMap[%d], "react-native").Linking;
      var sub = Linking.addEventListener('url', ({ url }) => {
        var found = /kzpreview=([a-z-]+)/.exec(url);
        if (!found) return;
        var sb = require(_dependencyMap[%d], "@/lib/supabase").getSupabase();
        loadPreview(sb, found[1]).then(setPreview, err => console.log('KZPREVIEW failed ' + err.message));
      });
      return () => sub.remove();
    }, []);
    var profile = (0, _react.useMemo)(() => {
      var real = toProfile(session);
      return real && preview ? { ...real, ...preview } : real;
    }, [session, preview]);'''%(k+1,k))
sub('  function AuthProvider({','''  var PREVIEW_SECTIONS = { dashboard: 'dashboard', tasks: 'tasks', attendance: 'attendance', production: 'production', inventory: 'inventory', orders: 'order-management', sales: 'sales', customers: 'customers', billing: 'billing', purchases: 'purchases', accounting: 'accounting', budget: 'budget-requirements', employees: 'employees-hr', marketing: 'marketing', messenger: 'messenger', admin: 'admin-panel', changelog: 'changelog', bug_report: 'bug-report', usage_analytics: 'usage', library: 'library' };
  var PREVIEW_TABS = { expenses: 'expenses', payroll: 'payroll', purchases: 'purchases', vat_bills: 'vat-bills', journal: 'journal', ledger: 'ledger', pl: 'pnl', balance_sheet: 'balance-sheet', bank: 'bank', order_pl: 'order-pnl', kpi: 'kpi', day_book: 'day-book' };
  async function loadPreview(sb, id) {
    var [pos, perm, tabs, people] = await Promise.all([sb.from('positions').select('id, label, tier'), sb.from('position_permissions').select('position_id, section_id, can_view, can_edit').eq('position_id', id), sb.from('position_finance_tabs').select('position_id, tab_id, can_view').eq('position_id', id), sb.from('fs_employees').select('*')]);
    for (var res of [pos, perm, tabs, people]) if (res.error) throw res.error;
    var active = p => !/inactive|disabled|left/i.test(String(p.status ?? ''));
    if (id === 'list') {
      console.log('KZPREVIEW list ' + JSON.stringify(pos.data.map(r => [r.id, r.label, r.tier, people.data.filter(p => p.positionId === r.id && active(p)).length])));
      return null;
    }
    var role = pos.data.find(r => r.id === id);
    if (!role) throw new Error('no position ' + id);
    var holder = people.data.find(p => p.positionId === id && active(p));
    var name = String(holder?.name || role.label);
    var permissions = {};
    var canEdit = {};
    for (var section in PREVIEW_SECTIONS) {
      var row = perm.data.find(r => r.section_id === section);
      var key = PREVIEW_SECTIONS[section];
      permissions[key] = !!(key === 'library' ? row?.can_edit : row?.can_view);
      canEdit[key] = !!row?.can_edit;
    }
    permissions.canEdit = canEdit;
    var finance = {};
    for (var tab in PREVIEW_TABS) finance[PREVIEW_TABS[tab]] = !!tabs.data.find(r => r.tab_id === tab)?.can_view;
    permissions.finance = finance;
    var tier = Number(role.tier) || 0;
    var appRole = tier >= 4 ? 'super_admin' : tier === 3 ? id === 'director' ? 'uk_admin' : 'nepal_admin' : tier === 2 ? 'nepal_admin' : tier === 1 ? 'nepal_staff' : 'employee';
    console.log('KZPREVIEW shown ' + id + ' holder=' + (holder ? 'yes' : 'no'));
    // personId, uid and email stay the signed-in person's own.
    return { name, initials: name.split(/\\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase(), positionId: id, jobRole: role.label, role: appRole, permissions };
  }
  function AuthProvider({''')
b=b[:s]+m+b[end:]
open(out,'w',encoding='utf-8',newline='').write(b)
print('preview made')
