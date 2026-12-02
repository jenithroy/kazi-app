import re
p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
e=b.index('"src/components/ui/screen-header.tsx");'); s=b.rfind('__d(function',0,e); end=b.index('\n',e); m=b[s:end]
def rx(pat,new):
    global m
    m,n=re.subn(pat,lambda g:new,m,flags=re.S); assert n==1,(n,pat)
rx(r'children: \[\(0, _reactJsxRuntime\.jsx\)\(_reactNative\.Text, \{\s*style: \[styles\.title,.*?children: subtitle\s*\}\) : null\]',
'''children: (0, _reactJsxRuntime.jsx)(_reactNative.Text, {
          style: [styles.title, {
            color: theme.textPrimary,
            fontSize: showBack ? 18 : 25
          }],
          numberOfLines: 1,
          children: title
        })''')
# The title wrapper now holds one child.
rx(r'\(0, _reactJsxRuntime\.jsxs\)\(_reactNative\.View, \{\s*style: styles\.titleWrap,','(0, _reactJsxRuntime.jsx)(_reactNative.View, {\n        style: styles.titleWrap,')
rx(r"\n    subtitle,\n    showBack = true,",'\n    showBack = true,')
rx(r',\s*subtitle: \{\s*fontFamily: _theme\.fontFamily\.regular,\s*fontSize: 12\.5\s*\}','')
b=b[:s]+m+b[end:]
open(p,'w',encoding='utf-8',newline='').write(b)
print('patched')
