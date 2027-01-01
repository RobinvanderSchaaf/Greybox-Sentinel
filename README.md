# Greybox Sentinel

Greybox Sentinel is a Discord community and moderation bot. **Greybox Nexus** is its staff dashboard. The bot also provides onboarding, community tools, progression, an economy, tickets, temporary voice rooms, and music.

## What it can do

### Moderation and server administration

- `/warn`, `/warnings`, `/clearwarns`: issue, review, and clear warnings. Configured warning thresholds can escalate to timeouts, kicks, and bans when Greybox Sentinel has the required Discord permissions.
- `/vtimeout`, `/untimeout`, `/kick`, `/ban`, `/unban`, `/softban`: manage member access and timeouts.
- `/purge`, `/slowmode`, `/lock`, `/unlock`, `/nick`: manage messages, channel pace and access, and member nicknames.
- `/config`: configure channels, onboarding roles, automatic protection, warning thresholds, XP, and level rewards.
- Automatic message protection can block configured terms, invites, links, and spam. Staff choose delete, warn, or timeout behavior where supported.
- `/syncmembers` repairs missing onboarding roles. Role assignment checks Discord permissions, role hierarchy, and dangerous role permissions.

### Onboarding and self roles

- `/setup` posts the rules and verification panel. New members receive the configured pending/unverified role; accepting the rules swaps it for the configured member/resident role.
- `/roles` posts buttons for configured Gaming, Sim Racing, FPS, RPG, Streams, Videos, Announcements, Giveaways, and Events roles. Each button works by the role ID selected in Settings.
- Welcome messages link to standard `rules`, `roles`, and `general` channels when those names exist.

### Community tools

- `/suggest` submits ideas. Members vote with buttons; staff review status and notes in Nexus.
- `/poll` creates a poll with up to four choices and optional timed results.
- `/event` posts an event with RSVP buttons.
- `/giveaway`, `/endgiveaway`, and `/giveaways` create, end, cancel, list, and reroll giveaways. Scheduled draws run automatically.
- `/apply` submits a private staff application. Staff review applications in Nexus; accepting one does not automatically grant a role.
- Ticket panels open private support or appeal tickets. Staff can claim, add participants, review appeals, reopen, close, and save transcripts.
- `/prompt schedule` posts a conversation prompt later; `/prompt cancel` cancels a scheduled prompt.
- `/8ball`, `/coinflip`, `/roll`, `/choose`, `/afk`, `/gif`, and `/pokemon` provide lightweight community activities. `/gif` requires a GIPHY API key. Pokémon rounds can run on a schedule.

### Levels, rewards, and Greybox Credits

- Chat XP, cooldowns, excluded channels, multiplier roles, and level rewards are configurable. `/rank`, `/leaderboard`, and `/xpadmin` show or adjust progression.
- `/balance`, `/daily`, `/work`, `/give`, `/shop`, and `/buy` manage Greybox Credits and safe role rewards.
- Wallet data remains in the existing `VoidWallet` database model so current balances are preserved.

### Music and voice

- Dynamic Voice creates temporary rooms from a configured join-to-create channel. Owners can rename, limit, lock, set visibility, invite people, and transfer ownership from the control panel.
- Music supports YouTube videos/playlists, SoundCloud tracks, and direct audio URLs with supported extensions. Members can queue links in the active music channel or use `/music` controls. The session DJ can pause, resume, skip, remove tracks, shuffle, clear, stop, and use genre search/queue commands.
- Queue state is stored in the database. After a restart, use `/music start` in voice to reconnect and resume the saved queue. The current track restarts from the beginning if interrupted by shutdown.
- Music needs Connect and Speak in voice, View Channel and Send Messages in the music text channel, and Manage Messages if accepted link posts should be deleted. Message Content Intent must be enabled in the Discord Developer Portal.
- `/trivia start` runs a 60-second interactive round. `/trivia leaderboard` shows persistent server scores.

## Greybox Nexus dashboard

Nexus is a staff-only local web dashboard with these pages:

- **Overview:** shows Greybox Sentinel status, suggestion/giveaway/event/application counts, feature state, and links to the main control areas.
- **Suggestions:** search, filter, accept/decline/plan suggestions, and add a community-facing staff note.
- **Moderation:** inspect warnings, bans, timeouts, kicks and recent moderation records; take actions allowed by Discord permissions and role hierarchy.
- **Members:** search and filter members, open profiles, and review XP, roles, timeouts, and warning history.
- **Community:** end or cancel giveaways, cancel upcoming events, review staff applications, and inspect shop items.
- **Music:** view the active track, queue, voice channel and session DJ.
- **Settings:** configure onboarding, channels, roles, tickets, music, voice rooms, Pokémon schedules, protection, XP, level rewards, and shop items. Greybox branding is fixed across Nexus.
- **Audit:** review recent dashboard settings, moderation, suggestion, giveaway, event, economy, and application actions.

Sign-in uses Discord OAuth. The server owner and members with Manage Server can access Nexus. Moderation actions also check the actor's Discord permission and role hierarchy. Nexus serves only the Greybox server configured by `GUILD_ID`; there is no server picker or per-server branding.

## Requirements

- Node.js 22.22.2 or newer (or a supported Node 24/26 release).
- A Discord application and bot, with Server Members Intent and Message Content Intent enabled.
- A PostgreSQL database and the Discord bot token.
- Optional: a GIPHY API key for `/gif`.

## Configure and run

1. Copy `.env.example` to `.env` and set `DATABASE_URL`, `DISCORD_TOKEN`, `CLIENT_ID`, and `GUILD_ID`. Keep `.env` private.
2. Install dependencies with `npm install`.
3. If using Neon, set `DATABASE_URL` to the pooled connection string for the running bot and optionally set `DIRECT_URL` to Neon's direct, unpooled connection string for schema updates. The Prisma CLI uses `DIRECT_URL` when it is set. Apply schema updates by previewing first:

   ```powershell
   .\node_modules\.bin\prisma.cmd db update --dry-run
   .\node_modules\.bin\prisma.cmd db update --advance-ref db
   ```

   The Prisma config reads `DATABASE_URL` from `.env`. SQL alternatives, when needed, are the ordered files in `migrations/` for suggestions, community features, feature pack, audit, music/trivia, and release settings.

4. Configure the dashboard OAuth values in `.env`: `DISCORD_CLIENT_SECRET`, `DASHBOARD_BASE_URL`, `DASHBOARD_HOST`, `DASHBOARD_PORT`, and a private `DASHBOARD_SESSION_SECRET`. Add `${DASHBOARD_BASE_URL}/auth/callback` to the Discord application's OAuth2 redirects. For a local-only dashboard, keep the host at `127.0.0.1` and use `http://127.0.0.1:8787`.
5. In Discord, grant Greybox Sentinel the permissions required by the features you enable. For role assignment, place its bot role above the roles it must assign and below staff roles it must not outrank.
6. Register slash commands and build the app:

   ```powershell
   npm run deploy
   npm run build
   ```

7. Start the bot with `npm start`. For development, use `npm run dev`. Open `http://127.0.0.1:8787` for Nexus.

Use the dashboard Settings page to select channel and role IDs after first launch. Optional channel and role variables in `.env.example` seed initial settings; configured IDs continue to work after a Discord role is renamed. Nexus is designed to stay private to the Greybox host. For a Raspberry Pi deployment, keep it bound to `127.0.0.1` behind a private HTTPS reverse proxy, set `DASHBOARD_BASE_URL` to that HTTPS address, and add its `/auth/callback` URL to the Discord application.

### Pi controls in Nexus

The Settings page includes a controlled Pi command panel for `update`, `restart`, `status`, `logs`, and `temperature`. It accepts only those fixed actions; it does not run arbitrary shell input. Dashboard API requests still require an authorized Discord account and same-origin request checks. Update and restart actions are written to the dashboard audit log.

On the Pi, install the narrow sudo rule once after pulling the project:

```bash
sudo visudo -cf /opt/greybox-sentinel/deploy/greybox-sentinel-dashboard.sudoers
sudo install -o root -g root -m 0440 /opt/greybox-sentinel/deploy/greybox-sentinel-dashboard.sudoers /etc/sudoers.d/greybox-sentinel-dashboard
sudo visudo -cf /etc/sudoers.d/greybox-sentinel-dashboard
```

This grants the `greybox-sentinel` service account permission only to start the existing update unit and restart the bot unit. It does not grant general root shell access. The status, log, and temperature actions run without elevated privileges; the service account must already be able to read the system journal for log output.

## Slash command reference

| Area | Commands |
| --- | --- |
| Onboarding and help | `/help`, `/setup`, `/roles`, `/syncmembers` |
| Member information | `/profile`, `/userinfo`, `/serverinfo`, `/avatar` |
| Moderation | `/warn`, `/warnings`, `/clearwarns`, `/vtimeout`, `/untimeout`, `/kick`, `/ban`, `/unban`, `/softban`, `/purge`, `/slowmode`, `/lock`, `/unlock`, `/nick` |
| Configuration | `/config view`, `/config channels`, `/config roles`, `/config protection`, `/config warnings`, `/config xp`, `/config xp-reward` |
| Community | `/suggest`, `/poll`, `/event`, `/giveaway`, `/endgiveaway`, `/giveaways`, `/apply`, `/prompt`, `/trivia`, `/pokemon`, `/gif` |
| Progression and economy | `/rank`, `/leaderboard`, `/xpadmin`, `/balance`, `/daily`, `/work`, `/give`, `/shop`, `/buy` |
| Music and voice | `/music`, `/voicepanel` |
| Small utilities | `/8ball`, `/coinflip`, `/roll`, `/choose`, `/afk` |

Run `npm run deploy` after changing slash command descriptions or options so Discord receives the updated command tooltips. Root command descriptions are branded as **Greybox Sentinel** during deployment.

## Discord role names referenced by the bot

The bot does not look up most role names directly. Onboarding roles, self-select roles, ticket staff roles, XP multiplier roles, and level rewards are selected and stored by Discord role ID. Renaming one of those roles in Discord preserves the selection. Nexus access now uses the server owner or Manage Server permission, not a configurable staff-role list.

The one fallback name check is the staff role **Greybox Core**. For transition compatibility the code also accepts the old name **Zerocore**. If the role is renamed, use **GREYBOX CORE**; its ID, permissions, hierarchy, and assignments can stay unchanged.

The onboarding settings call the two configured role IDs **Unverified** and **Resident**. Your planned **Unverified → Pending** rename and the **Member** role are safe: onboarding follows their existing role IDs, not their names. Self-role button labels are Gaming, Sim Racing, FPS, RPG, Streams, Videos, Announcements, Giveaways, and Events; each button uses whichever role ID is selected in Settings. XP rewards and explicitly selected ticket staff roles also follow IDs, so names such as Champion, Veteran, Ascended, Elite, and Inner Circle are not hard-coded.

If no ticket staff roles have been selected in Settings, the fallback looks for role names containing `staff`, `support`, `mod`, `moderator`, or `moderation`. Renaming a role away from those words can stop it being picked by this fallback; selecting it explicitly in Settings avoids that dependency.

## Notes

- Discord application username/avatar, server name/description, and live Discord roles are changed in Discord, not by this local project.
- Existing database models, environment variable names, OAuth cookie names, and component IDs are retained for compatibility.
- Music queue state is persisted; AFK notices and the in-memory active music session do not survive a full bot restart.
- Dashboard OAuth should stay on localhost until a private HTTPS reverse proxy and matching OAuth redirect are configured.
