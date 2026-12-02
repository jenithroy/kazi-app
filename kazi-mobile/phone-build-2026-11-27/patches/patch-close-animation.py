# Menus keep their contents while sliding down. Usage: python3 -I patch-close-animation.py <bundle>
import re, sys
path = sys.argv[1]
src = open(path, encoding='utf-8', newline='').read()

def module(name):
    end = re.search(r'(?m)^\},\d+,\[([\d,]*)\],"%s"\);' % re.escape(name), src)
    assert end, name
    return src.rfind('\n__d(function', 0, end.start()) + 1, end.end()

def once(text, old, new, where):
    assert text.count(old) == 1, (where, old, text.count(old))
    return text.replace(old, new)

# 1. The menu itself.
name = 'src/components/ui/bottom-sheet.tsx'
a, b = module(name); m = src[a:b]
anchor = "    var latestClose = (0, _react.useRef)(onClose);\n"
m = once(m, anchor, """    // While it slides away it goes on showing what it last showed. A screen often drops what a menu is about in the same render that
    // closes it, which emptied the menu and left nothing to see slide down.
    var showing = {
      children,
      pinned,
      overlay,
      headerAccessory,
      maxHeight
    };
    var lastShown = (0, _react.useRef)(showing);
    if (visible) lastShown.current = showing;
    var shown = lastShown.current;
""" + anchor, name)
for old, new in [
    ("              maxHeight,\n              backgroundColor: theme.surfaceRaised,",
     "              maxHeight: shown.maxHeight,\n              backgroundColor: theme.surfaceRaised,"),
    ("}), headerAccessory ? (0,", "}), shown.headerAccessory ? (0,"),
    ("children: headerAccessory\n", "children: shown.headerAccessory\n"),
    ("}), pinned ? (0,", "}), shown.pinned ? (0,"),
    ("children: pinned\n", "children: shown.pinned\n"),
    ("children: children\n", "children: shown.children\n"),
    ("}), overlay ? (0,", "}), shown.overlay ? (0,"),
    ("children: overlay\n", "children: shown.overlay\n"),
]:
    m = once(m, old, new, name)
src = src[:a] + m + src[b:]

# 2. Menus that returned nothing at all once their data was cleared.
def keep(var):
    return """    // Closing clears this at once; the last one stays on screen while the menu slides away.
    var kept = (0, require(_dependencyMap[%%d], "react").useRef)(%s);
    if (%s) kept.current = %s;
""" % (var, var, var)

for name, var in [
    ('src/screens/finance/ledger-entry-sheet.tsx', 'draft'),
    ('src/screens/marketing/entry-sheet.tsx', 'draft'),
    ('src/screens/production/order-sheet.tsx', 'draft'),
    ('src/screens/bug-reports/report-sheet.tsx', 'draft'),
    ('src/screens/bug-reports/detail-sheet.tsx', 'report'),
    ('src/screens/changelog/commit-detail-sheet.tsx', 'commit'),
]:
    a, b = module(name); m = src[a:b]
    deps = re.search(r'\},\d+,\[([\d,]*)\],"[^"]+"\);$', m).group(1).split(',')
    if '52' not in deps:
        old_tail = '[%s],"%s");' % (','.join(deps), name)
        deps.append('52')
        m = once(m, old_tail, '[%s],"%s");' % (','.join(deps), name), name)
    n = deps.index('52')
    head = keep(var) % n
    if var == 'commit':
        guard = "    if (!mounted || !commit) return null;\n"
        m = once(m, guard, head + "    commit = kept.current;\n" + guard, name)
    else:
        guard = "    if (!%s) return null;\n" % var
        extra = "    var open = !!report;\n" if var == 'report' else ''
        m = once(m, guard, head + extra + "    %s = kept.current;\n" % var + guard, name)
        if var == 'report':
            m = once(m, "visible: !!report,", "visible: open,", name)
    src = src[:a] + m + src[b:]
    print('patched', name, 'react at', n)

open(path, 'w', encoding='utf-8', newline='').write(src)
print('ok')
