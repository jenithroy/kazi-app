# Saved phone build, 27 November 2026

The TypeScript source for this build was never pushed from the Windows PC, so it is **not** the same app as
the source in the folder above. This is the compiled development bundle, copied off the phone on 29 November.

- `phone-bundle-2026-11-27.js`: the build as it was on the phone. Leave it unchanged.
- `phone-bundle-working.js`: the same build plus the changes of 29 and 30 November.
- `CHANGES.md`: those changes, written so they can be redone in real source. `patches/` holds the scripts.
- `changes-vs-this-machine.txt`, `module-list.txt`: how the build differed from the laptop's source.
- `serve-saved-bundle.mjs`: serves a bundle to the installed development build.

To run it: in `kazi-mobile/`, start `npx expo start --dev-client --localhost --port 8082`, then
`node phone-build-2026-11-27/serve-saved-bundle.mjs phone-build-2026-11-27/phone-bundle-working.js`
(port 8081), run `adb reverse tcp:8081 tcp:8081` and open the app on the phone.
