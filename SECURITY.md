# Greybox Sentinel Security Hardening

This version applies a security hardening pass to the existing Greybox Sentinel codebase.

## Included hardening

- Runtime permission checks in addition to Discord command permissions.
- Explicit moderator-vs-target role hierarchy checks for destructive moderation actions.
- Safe role validation for onboarding and self-selectable roles:
  - unmanaged role only
  - below the bot role
  - no dangerous moderation/administration permissions
- Safer `/config` validation for channels, roles, and warning escalation thresholds.
- Centralized guild configuration with a short in-memory cache.
- Centralized moderation logging with permission checks.
- Command and interaction rate limiting for sensitive/high-frequency actions.
- Poll validation, vote rate limiting, poll lifetime cleanup, and guild/channel binding.
- Spam tracker memory bounds and periodic cleanup.
- Automatic moderation now respects per-guild spam/invite protection settings.
- Removed full message-content logging from the console.
- Safer error messages with database URLs/tokens redacted when possible.
- `.env`/`.env.*` protection in `.gitignore`.
- `.env.example` added for safe configuration sharing.
- `/setup` is now staff-only via `ManageGuild`.
- Configured onboarding roles and channels are checked before Greybox Sentinel uses them.
- Parameterized SQL remains in place for warning deletion.

## Required after replacing the old project

Run:

```powershell
npm install
npm run build
npm run deploy
```

Then start normally with:

```powershell
npm run dev
```

For production:

```powershell
npm run build
npm start
```

## Important secret handling

The distributed project intentionally does **not** contain the uploaded `.env` file or `node_modules`.

Keep your real secrets only in a local `.env` file or your hosting provider's secret/environment configuration.

Because the uploaded archive contained a real `.env`, rotate the Discord bot token if that token is still active and treat the database connection string as compromised if it contained a real credential.
