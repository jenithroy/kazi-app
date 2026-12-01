# Notifications: the filter button moves into the header. Finance opens on ?tab=bank, where a bank
# notification links to (the notifications themselves are written by the database).
import re
p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
assert 'var mayOpenBank' not in b

class Mod:
    def __init__(s,name):
        s.name=name
        e=b.index('"%s");'%name); s.s=b.rfind('__d(function',0,e); s.e=b.index('\n',e); s.m=b[s.s:s.e]
    def sub(s,old,new):
        n=s.m.count(old); assert n==1,(s.name,n,old[:90]); s.m=s.m.replace(old,new)
    def rx(s,pat,new):
        s.m,n=re.subn(pat,lambda g:new,s.m,flags=re.S); assert n==1,(s.name,n,pat[:90])
    def save(s):
        global b
        b=b[:s.s]+s.m+b[s.e:]

# ---- the filter: one button the size of the back button, no row of its own
m=Mod('src/screens/notifications/filter-chips.tsx')
a=m.m.index('  /** Four short filters'); z=m.m.index('  var _c;\n  $RefreshReg$')
m.m=m.m[:a]+'''  /** The filter button in the header, the same size as the back button; it opens the options sheet. */
  function FilterChips({
    active,
    onPick,
    unreadCount
  }) {
    var theme = (0, _themeThemeProvider.useTheme)();
    var [open, setOpen] = (0, _react.useState)(false);
    var options = OPTIONS.map(o => ({
      ...o,
      count: o.id === 'unread' && unreadCount > 0 ? unreadCount : undefined
    }));
    var current = options.find(o => o.id === active) ?? options[0];
    var lit = current.id !== options[0].id;
    return (0, _reactJsxRuntime.jsxs)(_reactJsxRuntime.Fragment, {
      children: [(0, _reactJsxRuntime.jsxs)(_reactNative.Pressable, {
        accessibilityRole: "button",
        accessibilityLabel: `Filter: ${current.label}`,
        onPress: () => setOpen(true),
        hitSlop: 8,
        style: ({
          pressed
        }) => [styles.button, {
          backgroundColor: theme.surface,
          boxShadow: theme.shadows.card,
          opacity: pressed ? 0.7 : 1
        }],
        children: [(0, _reactJsxRuntime.jsx)(_componentsUiIcon.Icon, {
          name: "filter",
          size: 17,
          color: lit ? theme.accentWashText : theme.textSecondary
        }), lit ? (0, _reactJsxRuntime.jsx)(_reactNative.View, {
          style: [styles.dot, {
            backgroundColor: theme.accent
          }]
        }) : null]
      }), (0, _reactJsxRuntime.jsx)(_componentsUiOptionSheet.OptionSheet, {
        visible: open,
        onClose: () => setOpen(false),
        title: "Show notifications",
        options: options,
        active: active,
        onSelect: onPick
      })]
    });
  }
  _c = FilterChips;
  var styles = _reactNative.StyleSheet.create({
    button: {
      width: 38,
      height: 38,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center'
    },
    dot: {
      position: 'absolute',
      top: 8,
      right: 8,
      width: 7,
      height: 7,
      borderRadius: 4
    }
  });
'''+m.m[z:]
m.rx(r'var _reactNative = require\(_dependencyMap\[0\], "react-native"\);.*?var _reactJsxRuntime = require\(_dependencyMap\[2\], "react/jsx-runtime"\);',
     '''var _react = require(_dependencyMap[0], "react");
  var _reactNative = require(_dependencyMap[1], "react-native");
  var _themeThemeProvider = require(_dependencyMap[2], "@/theme/theme-provider");
  var _componentsUiIcon = require(_dependencyMap[3], "@/components/ui/icon");
  var _componentsUiOptionSheet = require(_dependencyMap[4], "@/components/ui/option-sheet");
  var _reactJsxRuntime = require(_dependencyMap[5], "react/jsx-runtime");''')
m.rx(r'\},2636,\[455,2237,72\],','},2636,[52,455,1858,1871,2238,72],')
m.save()

m=Mod('src/screens/notifications/notifications.tsx')
m.rx(r'subtitle: unreadCount > 0 \?.*?children: "Mark all read"\s*\}\)\s*\}\) : null\s*\}\), \(0, _reactJsxRuntime\.jsx\)\(_filterChips\.FilterChips, \{\s*active: filter,\s*onPick: setFilter,\s*unreadCount: unreadCount\s*\}\)',
'''rightSlot: (0, _reactJsxRuntime.jsxs)(_reactNative.View, {
          style: styles.headerActions,
          children: [unreadCount > 0 ? (0, _reactJsxRuntime.jsx)(_reactNative.Pressable, {
            onPress: markAllRead,
            hitSlop: 8,
            children: (0, _reactJsxRuntime.jsx)(_reactNative.Text, {
              style: [styles.markAll, {
                color: theme.accentDeep
              }],
              children: "Mark all read"
            })
          }) : null, (0, _reactJsxRuntime.jsx)(_filterChips.FilterChips, {
            active: filter,
            onPick: setFilter,
            unreadCount: unreadCount
          })]
        })
      })''')
m.sub('''    content: {
      padding: 16,''','''    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14
    },
    content: {
      padding: 16,
      paddingTop: 4,''')
m.save()

# ---- finance opens on the tab a link names (bank notifications use ?tab=bank)
m=Mod('src/screens/finance/finance.tsx')
m.sub("var homeTab = isAccounting ? 'journal' : 'overview';",
'''var homeTab = isAccounting ? 'journal' : 'overview';
    var linkedTab = (0, _expoRouter.useLocalSearchParams)().tab;
    var mayOpenBank = !isAccounting && financeTab('bank');
    (0, _react.useEffect)(() => {
      if (linkedTab === 'bank' && mayOpenBank) {
        setDrill(null);
        setTab('bank');
      }
    }, [linkedTab, mayOpenBank]);''')
m.save()

open(p,'w',encoding='utf-8',newline='').write(b)
print('patched')
