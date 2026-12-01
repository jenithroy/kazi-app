import re
p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
e=b.index('"src/screens/more/more.tsx");'); s=b.rfind('__d(function',0,e); end=b.index('\n',e); m=b[s:end]
m,n=re.subn(r'leading: \(0, _reactJsxRuntime\.jsx\)\(_componentsUiAvatar\.Avatar, \{.*?\}\),\s*title: profile\.name,',
            'icon: "user",\n            title: "Profile",',m,flags=re.S)
assert n==1,n
open(p,'w',encoding='utf-8',newline='').write(b[:s]+m+b[end:])
print('patched')
