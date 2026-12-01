import re
p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
def edit(name,fn):
    global b
    e=b.index('"%s");'%name); s=b.rfind('__d(function',0,e); end=b.index('\n',e); b=b[:s]+fn(b[s:end])+b[end:]
def rx(m,pat,new):
    m,n=re.subn(pat,lambda g:new,m,flags=re.S); assert n==1,(n,pat); return m
assert re.search(r'^\},2294,\[[\d,]*\],"src/components/ui/switcher-button\.tsx"\);$',b,re.M)
def stage(m):
    a=m.index('  /** Stage filter for the pipeline'); z=m.index('  _c = StageChips;')
    new='''  /** Stage filter for the pipeline: the same bar as Finance's Section picker, opening the stage list. */
  function StageChips({
    filters,
    active,
    onChange
  }) {
    var [open, setOpen] = (0, _react.useState)(false);
    var current = filters.find(f => f.id === active) ?? filters[0];
    return (0, _reactJsxRuntime.jsxs)(_reactJsxRuntime.Fragment, {
      children: [(0, _reactJsxRuntime.jsx)(_switcherButton.SwitcherButton, {
        label: "Stage",
        value: current.label,
        count: current.count,
        onPress: () => setOpen(true)
      }), (0, _reactJsxRuntime.jsx)(_optionSheet.OptionSheet, {
        visible: open,
        onClose: () => setOpen(false),
        title: "Stage",
        options: filters,
        active: active,
        onSelect: onChange
      })]
    });
  }
'''
    m=m[:a]+new+m[z:]
    m=rx(m,r'var _componentsUiFilterChips = require\(_dependencyMap\[0\], "@/components/ui/filter-chips"\);\s*var _reactJsxRuntime = require\(_dependencyMap\[1\], "react/jsx-runtime"\);',
         '''var _react = require(_dependencyMap[0], "react");
  var _switcherButton = require(_dependencyMap[1], "@/components/ui/switcher-button");
  var _optionSheet = require(_dependencyMap[2], "@/components/ui/option-sheet");
  var _reactJsxRuntime = require(_dependencyMap[3], "react/jsx-runtime");''')
    return rx(m,r'\},2443,\[2237,72\],','},2443,[52,2294,2238,72],')
edit('src/screens/production/stage-chips.tsx',stage)
def quick(m):
    m=rx(m,r'\(0, _reactJsxRuntime\.jsxs\)\(_reactNative\.View, \{\s*style: styles\.textWrap,\s*children: \[(?=)', '(0, _reactJsxRuntime.jsx)(_reactNative.View, {\n          style: styles.textWrap,\n          children: ')
    m=rx(m,r'children: "Jump to"\s*\}\), \(0, _reactJsxRuntime\.jsx\)\(_reactNative\.Text, \{\s*style: \[styles\.sub,.*?children: "Any page you can open"\s*\}\)\]\s*\}\)',
         'children: "Jump to"\n          })\n        })')
    return rx(m,r',\s*sub: \{\s*fontSize: 11\.5,\s*lineHeight: 15\s*\}','')
edit('src/screens/dashboard/quick-links.tsx',quick)
def jump(m):
    return rx(m,r'\n\s*subtitle: m\.blurb,','')
edit('src/screens/jump-to/jump-to.tsx',jump)
open(p,'w',encoding='utf-8',newline='').write(b)
print('patched')
