# Rules for working in this repository

- **Never gitignore documents.** Plans, notes, decisions, rules and any other written document (`*.md` and the like, in the repo root or anywhere) belong in the repository. Do not add a `.gitignore` rule that hides them, and do not write a document and then leave it ignored or force-add it around a rule. If a document turns out to be ignored, fix the `.gitignore`. `.gitignore` is only for secrets, build output, machine-local files, recordings and other people's files.
- Written plans and notes go in a markdown file in the repo root (for example `PAYROLL_AUTOMATION.md`).

## Commit messages: mobile or website

Both the website's and the mobile app's Changelog show every commit and filter them into Mobile app and Website. A commit counts as **mobile** when it changes files under `kazi-mobile/`, and **website** otherwise. That is decided by the folder, not the message, so the message's scope is for readers. Still, every commit's subject line must say which app it is for, using a conventional-commit scope:

- **Mobile app** (anything under `kazi-mobile/`): `feat(mobile): ...`, `fix(mobile): ...`, `chore(mobile): ...`. Write the subject in plain words a team member would understand, because it appears in the app.
- **Website** (`src/`, `worker/`, website files under `supabase/`): `feat(web): ...`, `fix(web): ...`, `chore(web): ...`.
- **Both** (one change touching both apps): split it into two commits, one per scope. If that is not practical, use `(mobile)` when the change is for the phone, since only those commits show in the Changelog.
- Never leave out the scope on a mobile or website commit. A commit without it is hard to tell apart in the history.

## The live database

- The connection to the live Supabase database is saved in `mentions/supabase.txt` (gitignored: it holds the password). Never commit it, print it, or put it in a message, a document, a commit or a memory note. If the file is missing, ask the owner for the connection string; do not look for one elsewhere.
- Use `node scripts/live-db.cjs` for anything that touches the live database. It reads that file and keeps the password out of its output:
  - `query "select ..."` runs read-only.
  - `sql <file.sql>` is a dry run: it runs the file in a transaction and rolls it back. `sql <file.sql> --apply` commits. `--check "select ..."` looks at the result before the rollback.
- Apply a migration only when the user has asked for it: by hand, one file at a time, dry run first, then check the result. Never run `scripts/migrate.cjs` (its record of applied migrations is out of date).
