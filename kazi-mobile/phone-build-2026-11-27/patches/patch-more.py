import re
p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
e=b.index('"src/screens/more/more.tsx");'); s=b.rfind('__d(function',0,e); end=b.index('\n',e); m=b[s:end]
total=0
for pat in [r'\n\s*subtitle: `\$\{profile\.jobRole.*?· Account`,',
            r"\n\s*subtitle: unread > 0 \? `\$\{unread\} unread` : 'All caught up',",
            r'\n\s*subtitle: `\$\{MODE_LABEL\[mode\]\}.*?`,',
            r'\n\s*subtitle: m\.blurb']:
    m,n=re.subn(pat,'',m); assert n==1,(n,pat)
# The comment that followed the blurb is left before the next prop.
b=b[:s]+m+b[end:]
open(p,'w',encoding='utf-8',newline='').write(b)
print('patched')
