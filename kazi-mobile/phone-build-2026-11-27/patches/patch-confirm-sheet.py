import re
p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
NEW=999001
assert str(NEW) not in b
changed={}

class Mod:
    def __init__(s,name):
        s.name=name
        e=b.index('"%s");'%name); s.s=b.rfind('__d(function',0,e); s.e=b.index('\n',e); s.m=b[s.s:s.e]
    def sub(s,old,new,count=1):
        n=s.m.count(old)
        assert n==count,(s.name,n,old[:90])
        s.m=s.m.replace(old,new)
    def rx(s,pat,repl,count=1):
        s.m,n=re.subn(pat,repl,s.m,flags=re.S)
        assert n==count,(s.name,n,pat[:90])
    def dep(s,mid):
        mm=re.search(r'\},(\d+),\[([\d,null]*)\],"%s"\);$'%re.escape(s.name),s.m)
        lst=mm.group(2).split(',')
        idx=len(lst)
        s.m=s.m[:mm.start()]+'},%s,[%s],"%s");'%(mm.group(1),','.join(lst+[str(mid)]),s.name)
        return idx
    def save(s):
        global b
        b=b[:s.s]+s.m+b[s.e:]
def ask_fn(m):
    i=m.dep(NEW)
    return '(0, require(_dependencyMap[%d], "@/components/ui/ask-confirm").askConfirm)'%i
def req(title,body="This can't be undone.",label=None):
    return '{title: %s, body: %s%s}'%(title,body if body.startswith('`') else '"%s"'%body,', confirmLabel: "%s"'%label if label else '')
WEB="It is removed from the web app too."

# ---- finance
m=Mod('src/screens/finance/finance.tsx'); A=ask_fn(m)
def guard(m,decl,params,title,body=WEB,label=None):
    name=decl
    old='var %s = %s => {'%(name,params)
    call=params.strip('()')
    m.sub(old,'var %s = %s => %s(%s, () => %sNow(%s));\n    var %sNow = %s => {'%(name,params,A,req(title,body,label),name,call,name,params))
guard(m,'removeExpense','e','`Delete ${e.name}?`')
guard(m,'removeBill','bill','`Delete ${bill.fileName}?`')
guard(m,'removeJournal','()','"Delete this journal entry?"')
guard(m,'removeBankTx','tx','`Delete ${tx.description}?`')
guard(m,'handleClearOplCosts','()','`Clear the costs for ${oplOrder?.ref ?? "this order"}?`',WEB,'Clear')
m.save()

# ---- marketing, tasks
for name,title in [('src/screens/marketing/marketing.tsx','"Delete this entry?"'),('src/screens/tasks/tasks.tsx','`Delete ${draft?.title || "this task"}?`')]:
    m=Mod(name); A=ask_fn(m); guard(m,'handleDelete','()',title); m.save()

# ---- purchases
m=Mod('src/screens/purchases/purchases-pane.tsx'); A=ask_fn(m)
m.rx(r'onDelete: draft\.id \? \(\) => \{(.*?)\n(\s*)\} : undefined',
     lambda g:'onDelete: draft.id ? () => %s(%s, () => {%s\n%s}) : undefined'%(A,req('"Delete this purchase?"',WEB),g.group(1),g.group(2)))
m.save()

# ---- employees: the confirmation card replaces "tap again"
m=Mod('src/screens/employees-hr/employee-sheet.tsx'); A=ask_fn(m)
m.rx(r'var handleDelete = \(\) => \{\s*if \(!onDelete\) return;.*?onDelete\(\);\s*\};',
     lambda g:'''var handleDelete = () => {
      if (!onDelete) return;
      haptics.warned();
      %s({title: `Deactivate ${draft.name.trim() || "this person"}?`, body: "They are marked inactive and their login is revoked.", confirmLabel: "Deactivate"}, () => {
        haptics.committed();
        onDelete();
      });
    };'''%A)
m.save()

# ---- overtime
m=Mod('src/screens/attendance/overtime-sheet.tsx'); A=ask_fn(m)
m.rx(r"function removeIt\(o\) \{\s*if \(sure !== `a\$\{o\.id\}`\) return setSure\(`a\$\{o\.id\}`\);\s*setSure\(null\);\s*(void run\(.*?\);)\s*\}",
     lambda g:'''function removeIt(o) {
      %s({title: `Remove the overtime for ${nameOf(o.personId)}?`, body: `${(0, _dataAttendanceLiveShared.dayLabelOf)(o.date)}, ${o.from} to ${o.until}.`, confirmLabel: "Remove"}, () => {
        %s
      });
    }'''%(A,g.group(1)))
m.rx(r"function withdraw\(r\) \{\s*if \(sure !== `r\$\{r\.id\}`\) return setSure\(`r\$\{r\.id\}`\);\s*setSure\(null\);\s*(void run\(.*?\);)\s*\}",
     lambda g:'''function withdraw(r) {
      %s({title: "Withdraw this request?", body: `Overtime on ${(0, _dataAttendanceLiveShared.dayLabelOf)(r.date)}.`, confirmLabel: "Withdraw"}, () => {
        %s
      });
    }'''%(A,g.group(1)))
m.save()

# ---- profile photo
m=Mod('src/components/person/person-sheet.tsx'); A=ask_fn(m)
m.sub('onPress: removePhoto,','onPress: () => %s(%s, removePhoto),'%(A,req('"Remove your photo?"',"Your initials are shown instead.",'Remove')))
m.save()

# ---- stock photos
m=Mod('src/screens/inventory/inventory.tsx'); A=ask_fn(m)
m.sub('onRemoveUpload: handleRemoveUpload,','onRemoveUpload: i => %s(%s, () => handleRemoveUpload(i)),'%(A,req('"Remove this file?"',"It is taken off this new item.",'Remove')))
m.save()

# ---- shared photo slot and page strip
m=Mod('src/components/ui/editor-kit.tsx'); A=ask_fn(m)
SAVE="It is taken off the record when you save."
m.rx(r'label: "Remove",(\s*)onPress: onRemove,',lambda g:'label: "Remove",%sonPress: () => %s(%s, onRemove),'%(g.group(1),A,req('"Remove this photo?"',SAVE,'Remove')))
m.sub('onPress: () => onRemove(index),','onPress: () => %s(%s, () => onRemove(index)),'%(A,req('"Remove this page?"',SAVE,'Remove')))
m.save()

# ---- tech pack rows
m=Mod('src/screens/inventory/tech-pack-editor.tsx'); A=ask_fn(m)
for field,what in [('measurements','measurement'),('fabrics','fabric')]:
    m.rx(r'onPress: \(\) => onChange\(\{(\s*%s: draft\.%s\.filter\(\(_, i\) => i !== index\)\s*)\}\),'%(field,field),
         lambda g:'onPress: () => %s(%s, () => onChange({%s})),'%(A,req('"Remove this %s?"'%what,SAVE,'Remove'),g.group(1)))
m.save()

# ---- line items
for name,fn,call in [('src/screens/billing/doc-sheet.tsx','removeLine','removeLine(i)'),('src/screens/billing/invoice-sheet.tsx','removeLine','removeLine(i)'),('src/screens/purchases/add-sheet.tsx','onRemove','onRemove(index)')]:
    m=Mod(name); A=ask_fn(m)
    m.sub('onPress: () => %s,'%call,'onPress: () => %s(%s, () => %s),'%(A,req('"Remove this line?"',"What is typed in it is lost.",'Remove'),call))
    m.save()

# ---- attached files on new forms
for name,field,what in [('src/screens/finance/add-expense-sheet.tsx','hasReceipt','VAT bill'),('src/screens/budget-requirements/add-sheet.tsx','quote','quotation')]:
    m=Mod(name); A=ask_fn(m)
    m.rx(r'onPress: \(\) => onChange\(\{\s*%s: !draft\.%s\s*\}\),'%(field,field),
         lambda g:'onPress: () => draft.%s ? %s(%s, () => onChange({%s: false})) : onChange({%s: true}),'%(field,A,req('"Remove the %s?"'%what,"You can attach it again.",'Remove'),field,field))
    m.save()

# ---- OrderSheet can draw its form inside another sheet
m=Mod('src/screens/production/order-sheet.tsx')
m.sub('    onSave\n  }) {\n    _s();','    onSave,\n    embedded\n  }) {\n    _s();')
m.sub('return (0, _reactJsxRuntime.jsxs)(_componentsUiBottomSheet.BottomSheet, {','return (0, _reactJsxRuntime.jsxs)(embedded ? EmbeddedForm : _componentsUiBottomSheet.BottomSheet, {')
m.sub('  function OrderSheet({','''  /** The form on its own, for a panel inside a sheet that is already open. */
  function EmbeddedForm({
    children
  }) {
    return (0, _reactJsxRuntime.jsx)(_reactNative.View, {
      style: {
        gap: 20
      },
      children: children
    });
  }
  function OrderSheet({''')
m.save()

# ---- order menu: pinned buttons and panels
m=Mod('src/screens/production/production.tsx')
r=m.dep(1328)
m.sub('var _bottomSheet = require(_dependencyMap[28], "@/components/ui/bottom-sheet");',
      'var _bottomSheet = require(_dependencyMap[28], "@/components/ui/bottom-sheet");\n  var _reanimated = require(_dependencyMap[%d], "react-native-reanimated");'%r)
m.rx(r'(var \[confirmDelete, setConfirmDelete\] = \(0, _react\.useState\)\(false\);)',lambda g:g.group(1)+'''

    // The order menu shows one panel at a time: the details, the edit form or the delete question.
    var panel = confirmDelete ? 'delete' : sheetMode === 'edit' && selectedId ? 'edit' : 'detail';
    var menuScroll = (0, _react.useRef)(null);
    // Where the details were scrolled to, so going back lands in the same place.
    var detailOffset = (0, _react.useRef)(0);
    var restoreOffset = (0, _react.useRef)(null);
    var panelRef = (0, _react.useRef)('detail');
    var wentDeeper = (0, _react.useRef)(false);
    panelRef.current = panel;
    if (panel !== 'detail') wentDeeper.current = true;
    if (!selectedId) wentDeeper.current = false;
    (0, _react.useEffect)(() => {
      if (panel !== 'detail') {
        restoreOffset.current = detailOffset.current;
        menuScroll.current?.scrollTo({
          y: 0,
          animated: false
        });
        return;
      }
      if (restoreOffset.current === null) return;
      var timer = setTimeout(() => {
        menuScroll.current?.scrollTo({
          y: restoreOffset.current ?? 0,
          animated: false
        });
        restoreOffset.current = null;
      }, 120);
      return () => clearTimeout(timer);
    }, [panel]);''')
a=m.m.index('    // ---- Detail menu ---'); z=m.m.index('    // ---- List ---')
menu='''    // ---- Detail menu -------------------------------------------------------

    if (selected) lastSelected.current = selected;
    var shown = selected ?? lastSelected.current;
    var pill = shown ? STATUS_PILL[shown.status] : null;
    var closeDetail = () => {
      setConfirmDelete(false);
      closeSheet();
      setSelectedId(null);
      detailOffset.current = 0;
      restoreOffset.current = null;
    };
    var backToDetail = () => {
      if (panel === 'edit') closeSheet();
      setConfirmDelete(false);
    };
    var jsx = _reactJsxRuntime.jsx;
    var jsxs = _reactJsxRuntime.jsxs;
    var AnimatedView = _reanimated.default.View;
    var entering = panel !== 'detail' ? _reanimated.SlideInRight.duration(240) : wentDeeper.current ? _reanimated.SlideInLeft.duration(240) : undefined;
    // The buttons float over the content, so each one sits on a solid backing.
    var floating = (label, variant, onPress) => jsx(_reactNative.View, {
      style: [styles.floatingButton, {
        backgroundColor: theme.surfaceRaised,
        boxShadow: theme.shadows.floating
      }],
      children: jsx(_componentsUiButton.Button, {
        label: label,
        variant: variant,
        onPress: onPress,
        fullWidth: true
      })
    }, label);
    var panelTitle = panel === 'edit' ? `Edit ${shown?.ref ?? ''}` : 'Delete order';
    var header = !shown ? null : panel === 'detail' ? jsxs(AnimatedView, {
      entering: entering,
      style: styles.sheetHead,
      children: [jsxs(_reactNative.View, {
        style: styles.flex1,
        children: [jsx(_reactNative.Text, {
          style: [styles.sheetTitle, {
            color: theme.textPrimary
          }],
          numberOfLines: 1,
          children: shown.customer
        }), jsx(_reactNative.Text, {
          style: [styles.sheetSubtitle, {
            color: theme.textSecondary
          }],
          numberOfLines: 1,
          children: `${shown.ref} \\xB7 ${shown.product}`
        })]
      }), jsx(_componentsUiStatusPill.StatusPill, {
        status: pill.kind,
        label: pill.label
      })]
    }, "head-detail") : jsxs(AnimatedView, {
      entering: entering,
      style: styles.panelHead,
      children: [jsxs(_reactNative.Pressable, {
        onPress: backToDetail,
        accessibilityRole: "button",
        style: styles.backRow,
        hitSlop: 8,
        children: [jsx(_componentsUiIcon.Icon, {
          name: "chevron-left",
          size: 18,
          color: theme.textPrimary
        }), jsx(_reactNative.Text, {
          style: [styles.backLabel, {
            color: theme.textPrimary
          }],
          children: "Order"
        })]
      }), jsx(_reactNative.Text, {
        style: [styles.sheetTitle, {
          color: theme.textPrimary
        }],
        children: panelTitle
      })]
    }, "head-" + panel);
    var body = !shown ? null : panel === 'edit' ? jsx(_orderSheet.OrderSheet, {
      embedded: true,
      visible: true,
      mode: "edit",
      draft: draft,
      onClose: closeSheet,
      onChange: patchDraft,
      onSave: handleSave
    }) : panel === 'delete' ? jsxs(_reactNative.View, {
      style: styles.deletePanel,
      children: [jsx(_reactNative.Text, {
        style: [styles.deleteText, {
          color: theme.textSecondary
        }],
        children: `${shown.ref} for ${shown.customer} is removed from the web app too. This can't be undone.`
      }), jsxs(_reactNative.View, {
        style: styles.sheetActions,
        children: [floating("Keep it", "secondary", backToDetail), floating("Delete for good", "danger", () => handleDelete(shown))]
      })]
    }) : jsxs(_reactNative.View, {
      style: [styles.sheetBody, canEdit && styles.clearOfButtons],
      children: [jsx(_componentsUiPermissionNotice.PermissionNotice, {
        section: "order-management"
      }), jsx(_orderDetail.OrderDetail, {
        order: shown,
        canEdit: canEdit,
        onAdvance: () => moveOrder(shown, 1),
        onReverse: () => moveOrder(shown, -1),
        onHold: () => changeStatus(shown, 'on-hold', `${shown.ref} on hold`),
        onResume: () => changeStatus(shown, 'active', `${shown.ref} resumed`),
        onEmbellishments: next => setEmbellishments.mutate({
          id: shown.id,
          embellishments: next
        }),
        onAddNote: body => addOrderNote(shown, body)
      }, shown.id)]
    });
    var detailMenu = jsx(_bottomSheet.BottomSheet, {
      visible: !!selected,
      onClose: closeDetail,
      title: shown ? shown.ref : 'Order',
      maxHeight: 720,
      scrollRef: menuScroll,
      onScrollOffset: y => {
        if (panelRef.current === 'detail' && restoreOffset.current === null) detailOffset.current = y;
      },
      onBackPress: () => {
        if (panel === 'detail') return false;
        backToDetail();
        return true;
      },
      pinned: header,
      overlay: shown && canEdit && panel === 'detail' ? jsxs(_reactNative.View, {
        style: [styles.sheetActions, {
          width: _reactNative.Dimensions.get('window').width - 44
        }],
        children: [floating("Edit order", "secondary", () => openEdit(shown)), floating("Delete", "dangerOutline", () => setConfirmDelete(true))]
      }) : undefined,
      children: shown ? jsx(AnimatedView, {
        entering: entering,
        children: body
      }, "body-" + panel) : null
    });

'''
m.m=m.m[:a]+menu+m.m[z:]
# The separate form sheet is now only for a new order.
m.sub('visible: !!sheetMode,\n        mode: sheetMode,',"visible: sheetMode === 'new',\n        mode: sheetMode,",m.m.count('visible: !!sheetMode,\n        mode: sheetMode,'))
m.sub('''    sheetActions: {''','''    clearOfButtons: {
      paddingBottom: 48
    },
    floatingButton: {
      flex: 1,
      borderRadius: _theme.radii.md
    },
    panelHead: {
      gap: 8
    },
    backRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      alignSelf: 'flex-start'
    },
    backLabel: {
      fontFamily: _theme.fontFamily.medium,
      fontSize: 13
    },
    deletePanel: {
      gap: 18
    },
    deleteText: {
      fontSize: 13.5,
      lineHeight: 20
    },
    sheetActions: {''')
m.save()

# ---- the shared question, mounted once beside the profile sheet
module='''__d(function (global, require, _$$_IMPORT_DEFAULT, _$$_IMPORT_ALL, module, exports, _dependencyMap) {
  "use strict";

  Object.defineProperty(exports, '__esModule', {
    value: true
  });
  exports.askConfirm = askConfirm;
  exports.ConfirmHost = ConfirmHost;
  var _react = require(_dependencyMap[0], "react");
  var _reactJsxRuntime = require(_dependencyMap[1], "react/jsx-runtime");
  var _confirmSheet = require(_dependencyMap[2], "./confirm-sheet");
  var show = null;

  /** Asks before something is deleted or removed. `onConfirm` runs only if the person agrees. */
  function askConfirm(request, onConfirm) {
    show?.({
      ...request,
      onConfirm
    });
  }
  function ConfirmHost() {
    var [request, setRequest] = (0, _react.useState)(null);
    var [visible, setVisible] = (0, _react.useState)(false);
    var answered = (0, _react.useRef)(true);
    (0, _react.useEffect)(() => {
      show = next => {
        answered.current = false;
        setRequest(next);
        setVisible(true);
      };
      return () => {
        show = null;
      };
    }, []);
    if (!request) return null;
    return (0, _reactJsxRuntime.jsx)(_confirmSheet.ConfirmSheet, {
      visible: visible,
      title: request.title,
      body: request.body,
      confirmLabel: request.confirmLabel ?? 'Delete',
      onCancel: () => {
        answered.current = true;
        setVisible(false);
      },
      onConfirm: () => {
        if (answered.current) return;
        answered.current = true;
        setVisible(false);
        request.onConfirm();
      }
    });
  }
},%d,[52,72,2381],"src/components/ui/ask-confirm.tsx");
'''%NEW
i=b.index('\n__r(4);\n')+1
b=b[:i]+module+b[i:]
m=Mod('src/app/_layout.tsx')
k=m.dep(NEW)
m.sub('(0, _reactJsxRuntime.jsx)(_componentsPersonPersonSheet.PersonSheet, {})]',
      '(0, _reactJsxRuntime.jsx)(_componentsPersonPersonSheet.PersonSheet, {}), (0, _reactJsxRuntime.jsx)(require(_dependencyMap[%d], "@/components/ui/ask-confirm").ConfirmHost, {})]'%k)
m.save()
open(p,'w',encoding='utf-8',newline='').write(b)
print('patched')
