import re
p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
assert '999002' not in b
ROUTE=999002
def get(name):
    e=b.index('"%s");'%name); s=b.rfind('__d(function',0,e); return s,b.index('\n',e)
def edit(name,fn):
    global b
    s,end=get(name); b=b[:s]+fn(b[s:end])+b[end:]
def sub(m,old,new):
    assert m.count(old)==1,(m.count(old),old[:80]); return m.replace(old,new)
def add_deps(m,name,ids):
    mm=re.search(r'\},(\d+),\[([\d,null]*)\],"%s"\);$'%re.escape(name),m)
    lst=mm.group(2).split(','); k=len(lst)
    return m[:mm.start()]+'},%s,[%s],"%s");'%(mm.group(1),','.join(lst+[str(i) for i in ids]),name),k
# module ids by name, read from the bundle
def mid(name):
    return int(re.search(r'^\},(\d+),\[[\d,null]*\],"%s"\);$'%re.escape(name),b,re.M).group(1))

def sheet(m):
    n='src/components/person/person-sheet.tsx'
    m,k=add_deps(m,n,[mid('src/components/ui/screen-header.tsx'),mid('src/lib/use-back-handler.ts'),mid('src/lib/use-keyboard-inset.ts'),970,2050,455,1328,52,1858])
    r=lambda i,label:'require(_dependencyMap[%d], "%s")'%(k+i,label)
    m=sub(m,'  function PersonSheet() {\n    _s();','''  /** The same profile drawn as a page of its own, taking what the sheet would be given. */
  function ProfilePage({
    scrollRef,
    onScrollOffset,
    onContentSizeChange,
    onBackPress,
    pageTitle,
    children
  }) {
    var theme = (0, %s.useTheme)();
    var insets = (0, %s.useSafeAreaInsets)();
    var keyboardStyle = (0, %s.useKeyboardInset)(0);
    var router = %s.router;
    var native = %s;
    var Animated = %s.default;
    var jsx = _reactJsxRuntime.jsx;
    (0, %s.useBackHandler)(() => onBackPress?.() ?? false);
    var back = () => {
      if (onBackPress?.()) return;
      if (router.canGoBack()) router.back();else router.navigate('/');
    };
    return (0, _reactJsxRuntime.jsxs)(Animated.View, {
      style: [{
        flex: 1,
        backgroundColor: theme.screen
      }, keyboardStyle],
      children: [jsx(%s.ScreenHeader, {
        title: pageTitle,
        onBack: back
      }), jsx(native.ScrollView, {
        ref: scrollRef,
        contentContainerStyle: {
          paddingHorizontal: 22,
          paddingTop: 8,
          paddingBottom: 26 + insets.bottom,
          gap: 20
        },
        keyboardShouldPersistTaps: "handled",
        scrollEventThrottle: 16,
        showsVerticalScrollIndicator: false,
        onScroll: e => onScrollOffset?.(e.nativeEvent.contentOffset.y),
        onContentSizeChange: () => onContentSizeChange?.(),
        children: children
      })]
    });
  }
  function PersonSheet({
    page
  }) {
    _s();'''%(r(8,'@/theme/theme-provider') if False else 'require(_dependencyMap[%d], "@/theme/theme-provider")'%m_theme(m),
              r(3,'react-native-safe-area-context'),r(2,'@/lib/use-keyboard-inset'),r(4,'expo-router'),r(5,'react-native'),r(6,'react-native-reanimated'),
              r(1,'@/lib/use-back-handler'),r(0,'@/components/ui/screen-header')))
    m=sub(m,'''var open = (0, _personSheetStore.useOpenPerson)();
    var {
      profile
    } = (0, _authAuthContext.useAuth)();''','''var stored = (0, _personSheetStore.useOpenPerson)();
    var {
      profile
    } = (0, _authAuthContext.useAuth)();
    // As a page it is always the signed-in person; as a sheet, whoever was tapped.
    var own = (0, %s.useMemo)(() => page && profile ? {
      id: profile.personId ?? null,
      name: profile.name
    } : null, [page, profile?.personId, profile?.name]);
    var open = page ? own : stored;'''%r(7,'react'))
    m=sub(m,'return (0, _reactJsxRuntime.jsx)(_componentsUiBottomSheet.BottomSheet, {\n      visible: !!open,',
          '''return (0, _reactJsxRuntime.jsx)(page ? ProfilePage : _componentsUiBottomSheet.BottomSheet, {
      pageTitle: pinned ? panelTitles[panel] ?? 'Profile' : 'Profile',
      visible: !!open,''')
    return m
def m_theme(m):
    # index of the theme provider already required by this module
    return int(re.search(r'require\(_dependencyMap\[(\d+)\], "@/theme/theme-provider"\)',m).group(1))
edit('src/components/person/person-sheet.tsx',sheet)

def more(m):
    m,n=re.subn(r'onPress: \(\) => \(0, _componentsPersonPersonSheetStore\.openPerson\)\(\{\s*id: profile\.personId \?\? null,\s*name: profile\.name\s*\}\)',
                "onPress: () => _expoRouter.router.push('/profile')",m); assert n==1,n
    return m
edit('src/screens/more/more.tsx',more)

CTX='src/app?ctx=e6a1aea4960de44c18a5ce9190ce6cab071b72da'
def ctx(m):
    m,k=add_deps(m,CTX,[ROUTE])
    return sub(m,'    "./(app)/roles.tsx": {','''    "./(app)/profile.tsx": {
      enumerable: true,
      get() {
        return require(_dependencyMap[%d], "src/app/(app)/profile.tsx");
      }
    },
    "./(app)/roles.tsx": {'''%k)
edit(CTX,ctx)

route='''__d(function (global, require, _$$_IMPORT_DEFAULT, _$$_IMPORT_ALL, module, exports, _dependencyMap) {
  "use strict";

  Object.defineProperty(exports, '__esModule', {
    value: true
  });
  exports.default = ProfileRoute;
  var _personSheet = require(_dependencyMap[0], "@/components/person/person-sheet");
  var _reactJsxRuntime = require(_dependencyMap[1], "react/jsx-runtime");
  /** Your own profile as a page, pushed from More. */
  function ProfileRoute() {
    return (0, _reactJsxRuntime.jsx)(_personSheet.PersonSheet, {
      page: true
    });
  }
},%d,[%d,72],"src/app/(app)/profile.tsx");
'''%(ROUTE,mid('src/components/person/person-sheet.tsx'))
i=b.index('\n__r(4);\n')+1
b=b[:i]+route+b[i:]
open(p,'w',encoding='utf-8',newline='').write(b)
print('patched')
