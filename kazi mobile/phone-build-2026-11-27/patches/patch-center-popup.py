import re
p='phone-bundle-working.js'
b=open(p,encoding='utf-8',newline='').read()
def edit(name,fn):
    global b
    e=b.index('"%s");'%name); s=b.rfind('__d(function',0,e); end=b.index('\n',e)
    b=b[:s]+fn(b[s:end])+b[end:]
def sub(m,old,new):
    assert m.count(old)==1,(m.count(old),old[:80]); return m.replace(old,new)

def confirm(m):
    a=m.index('children: [(0, _reactJsxRuntime.jsxs)(_reactNative.View, {\n            style: styles.textWrap,')
    z=m.index('  _s(ConfirmSheet,')
    new='''children: (0, _reactJsxRuntime.jsxs)(_reactNative.View, {
            style: {
              backgroundColor: theme.surfaceRaised
            },
            children: [(0, _reactJsxRuntime.jsxs)(_reactNative.View, {
              style: styles.textWrap,
              children: [(0, _reactJsxRuntime.jsx)(_reactNative.Text, {
                style: [styles.title, {
                  color: theme.textPrimary
                }],
                children: title
              }), (0, _reactJsxRuntime.jsx)(_reactNative.Text, {
                style: [styles.body, {
                  color: theme.textSecondary
                }],
                children: body
              })]
            }), (0, _reactJsxRuntime.jsxs)(_reactNative.View, {
              style: [styles.buttonRow, {
                borderTopColor: theme.borderStrong
              }],
              children: [choice('Cancel', theme.accent, onCancel), (0, _reactJsxRuntime.jsx)(_reactNative.View, {
                style: [styles.divider, {
                  backgroundColor: theme.borderStrong
                }]
              }, "divider"), choice(busy ? '\\u2026' : confirmLabel, tone === 'danger' ? theme.dangerWashText : theme.accent, onConfirm, busy)]
            })]
          })
        })]
      })
    });

    /** One of the two answers along the foot of the box: text only, split by a hairline. */
    function choice(label, color, onPress, disabled) {
      return (0, _reactJsxRuntime.jsx)(_reactNative.Pressable, {
        onPress: onPress,
        disabled: disabled,
        accessibilityRole: "button",
        style: ({
          pressed
        }) => [styles.choice, pressed && {
          backgroundColor: theme.draftWash
        }],
        children: (0, _reactJsxRuntime.jsx)(_reactNative.Text, {
          style: [styles.choiceLabel, {
            color: color
          }],
          numberOfLines: 1,
          children: label
        })
      }, label);
    }
  }
'''
    m=m[:a]+new+m[z:]
    m=sub(m,'backgroundColor: theme.surface,\n            boxShadow: theme.shadows.floating','backgroundColor: theme.background,\n            boxShadow: theme.shadows.floating')
    m=sub(m,'''style: [styles.root, {
          padding: 16,
          paddingBottom: Math.max(16, insets.bottom)
        }],''','style: [styles.root, {\n          padding: 40\n        }],')
    i=m.index('var styles = _reactNative.StyleSheet.create({'); j=m.index('\n  var _c;',i)
    styles='''var styles = _reactNative.StyleSheet.create({
    root: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center'
    },
    backdrop: {
      backgroundColor: 'rgba(10,21,18,0.6)'
    },
    card: {
      width: '100%',
      maxWidth: 300,
      borderRadius: 18,
      overflow: 'hidden'
    },
    textWrap: {
      paddingHorizontal: 20,
      paddingTop: 22,
      paddingBottom: 18,
      gap: 8
    },
    title: {
      fontFamily: _theme.fontFamily.semibold,
      fontSize: 17,
      textAlign: 'center'
    },
    body: {
      fontSize: 13,
      lineHeight: 19,
      textAlign: 'center'
    },
    buttonRow: {
      flexDirection: 'row',
      borderTopWidth: 1
    },
    divider: {
      width: 1
    },
    choice: {
      flex: 1,
      minHeight: 50,
      paddingHorizontal: 8,
      alignItems: 'center',
      justifyContent: 'center'
    },
    choiceLabel: {
      fontFamily: _theme.fontFamily.medium,
      fontSize: 15
    }
  });'''
    return m[:i]+styles+m[j:]
edit('src/components/ui/confirm-sheet.tsx',confirm)

def production(m):
    mm=re.search(r'\},(\d+),\[([\d,]*)\],"src/screens/production/production.tsx"\);$',m)
    lst=mm.group(2).split(','); k=len(lst)
    m=m[:mm.start()]+'},%s,[%s],"src/screens/production/production.tsx");'%(mm.group(1),','.join(lst+['999001']))
    m=sub(m,'floating("Delete", "dangerOutline", () => setConfirmDelete(true))',
          'floating("Delete", "dangerOutline", () => (0, require(_dependencyMap[%d], "@/components/ui/ask-confirm").askConfirm)({\n          title: `Delete ${shown.ref}?`,\n          body: `The order for ${shown.customer} is removed from the web app too. This can\'t be undone.`\n        }, () => handleDelete(shown)))'%k)
    a=m.index(": panel === 'delete' ? jsxs(_reactNative.View, {")
    z=m.index(': jsxs(_reactNative.View, {\n      style: [styles.sheetBody',a)
    m=m[:a]+m[z:]
    m=sub(m,"var panelTitle = panel === 'edit' ? `Edit ${shown?.ref ?? ''}` : 'Delete order';","var panelTitle = `Edit ${shown?.ref ?? ''}`;")
    return m
edit('src/screens/production/production.tsx',production)
open(p,'w',encoding='utf-8',newline='').write(b)
print('patched')
