p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
def edit(name,pairs):
    global b
    e=b.index('"%s");'%name); s=b.rfind('__d(function',0,e); end=b.index('\n',e); m=b[s:end]
    for old,new in pairs:
        assert m.count(old)==1,(name,m.count(old),old[:80]); m=m.replace(old,new)
    b=b[:s]+m+b[end:]
edit('src/components/ui/bottom-sheet.tsx',[
('  exports.BottomSheet = BottomSheet;\n','''  exports.BottomSheet = BottomSheet;
  exports.dismissAllSheets = dismissAllSheets;
'''),
('  function BottomSheet({','''  var openSheets = new Set();

  /** Closes every sheet that is open, for a link inside one that leaves for another page: closing only the top one would leave the rest covering it. */
  function dismissAllSheets() {
    [...openSheets].forEach(close => close());
  }
  function BottomSheet({'''),
('    var scroll = scrollRef ?? ownScrollRef;\n','''    var scroll = scrollRef ?? ownScrollRef;
    var latestClose = (0, _react.useRef)(onClose);
    latestClose.current = onClose;
    (0, _react.useEffect)(() => {
      if (!visible) return;
      var close = () => latestClose.current();
      openSheets.add(close);
      return () => {
        openSheets.delete(close);
      };
    }, [visible]);
'''),
])
edit('src/components/person/person-sheet.tsx',[
('(0, _personSheetStore.closePerson)();\n      _expoRouter.router.push(\'/roles\');',
 '(0, _componentsUiBottomSheet.dismissAllSheets)();\n      _expoRouter.router.push(\'/roles\');'),
])
open(p,'w',encoding='utf-8',newline='').write(b)
print('patched')
