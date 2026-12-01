p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
end=b.index('"src/screens/production/production.tsx");'); st=b.rfind('__d(function',0,end); eol=b.index('\n',end)
m=b[st:eol]
def sub(old,new):
    global m
    assert m.count(old)==1,(m.count(old),old[:80])
    m=m.replace(old,new)
sub("var _reactJsxRuntime = require(_dependencyMap[27], \"react/jsx-runtime\");",
    "var _reactJsxRuntime = require(_dependencyMap[27], \"react/jsx-runtime\");\n  var _bottomSheet = require(_dependencyMap[28], \"@/components/ui/bottom-sheet\");")
head,deps=m.rsplit('},2431,[',1); lst,tail=deps.split(']',1)
assert len(lst.split(','))==28; m=head+'},2431,['+lst+',2145]'+tail
sub("var scrollRef = (0, _libUseScrollTop.useScrollTop)(selectedId ?? 'list');",
    "var scrollRef = (0, _libUseScrollTop.useScrollTop)('list');\n    // The order last open, so the menu keeps its content while it slides away.\n    var lastSelected = (0, _react.useRef)(null);")
a=m.index('    // ---- Detail ---'); z=m.index('    // ---- List ---')
m=m[:a]+'''    // ---- Detail menu -------------------------------------------------------

    if (selected) lastSelected.current = selected;
    var shown = selected ?? lastSelected.current;
    var pill = shown ? STATUS_PILL[shown.status] : null;
    var closeDetail = () => {
      setConfirmDelete(false);
      setSelectedId(null);
    };
    var jsx = _reactJsxRuntime.jsx;
    var jsxs = _reactJsxRuntime.jsxs;
    var detailButton = (label, variant, onPress) => jsx(_componentsUiButton.Button, {
      label: label,
      variant: variant,
      onPress: onPress,
      style: styles.flex1
    });
    var detailMenu = jsx(_bottomSheet.BottomSheet, {
      visible: !!selected,
      onClose: closeDetail,
      title: shown ? shown.ref : 'Order',
      maxHeight: 720,
      onBackPress: () => {
        if (!confirmDelete) return false;
        setConfirmDelete(false);
        return true;
      },
      pinned: shown ? jsxs(_reactNative.View, {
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
      }) : null,
      children: shown ? jsxs(_reactNative.View, {
        style: styles.sheetBody,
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
        }, shown.id), canEdit ? jsxs(_reactNative.View, {
          style: styles.sheetActions,
          children: confirmDelete ? [jsx(_reactNative.View, {
            style: styles.flex1,
            children: detailButton("Keep it", "secondary", () => setConfirmDelete(false))
          }, "keep"), jsx(_reactNative.View, {
            style: styles.flex1,
            children: detailButton("Delete for good", "danger", () => handleDelete(shown))
          }, "gone")] : [jsx(_reactNative.View, {
            style: styles.flex1,
            children: detailButton("Edit order", "secondary", () => openEdit(shown))
          }, "edit"), jsx(_reactNative.View, {
            style: styles.flex1,
            children: detailButton("Delete", "dangerOutline", () => setConfirmDelete(true))
          }, "delete")]
        }) : null]
      }) : null
    });

'''.replace("style: styles.flex1\n    });\n    var detailMenu","\n    });\n    var detailMenu")+m[z:]
# The menu comes before the edit form, so the form opens on top of it.
i=m.rindex("}) : null, (0, _reactJsxRuntime.jsx)(_orderSheet.OrderSheet, {")
m=m[:i]+"}) : null, detailMenu, (0, _reactJsxRuntime.jsx)(_orderSheet.OrderSheet, {"+m[i+len("}) : null, (0, _reactJsxRuntime.jsx)(_orderSheet.OrderSheet, {"):]
sub("""    fabLabel: {""","""    sheetHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12
    },
    sheetTitle: {
      fontFamily: _theme.fontFamily.semibold,
      fontSize: 18
    },
    sheetSubtitle: {
      fontSize: 12.5,
      marginTop: 2
    },
    sheetBody: {
      gap: 12
    },
    sheetActions: {
      flexDirection: 'row',
      gap: 10
    },
    fabLabel: {""")
b=b[:st]+m+b[eol:]
open(p,'w',encoding='utf-8',newline='').write(b)
