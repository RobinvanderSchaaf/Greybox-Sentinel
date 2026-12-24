# Suggestions and dashboard setup

VoidBot now includes a staff-only browser dashboard with Suggestions, Moderation, Members, Community, and Settings pages. Staff sign in with Discord; dashboard access is granted to the server owner and members with a role at the same position as **Zerocore** or higher. Settings changes require **Manage Server**; moderation actions also check Discord permissions and role hierarchy.

## 1. Set the Discord values

In the server, enable Developer Mode in Discord, right-click `#suggestions`, and choose **Copy Channel ID**. Put that ID in the project's `.env` file:

```env
SUGGESTIONS_CHANNEL_ID=your_channel_id
```

In the Discord Developer Portal, open the same application used by VoidBot and copy its **OAuth2 Client Secret** into `.env`:

```env
DISCORD_CLIENT_SECRET=your_application_client_secret
DASHBOARD_BASE_URL=http://127.0.0.1:8787
DASHBOARD_HOST=127.0.0.1
DASHBOARD_PORT=8787
DASHBOARD_SESSION_SECRET=your_random_secret
```

Generate a random session secret in PowerShell with:

```powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 32
$rng.GetBytes($bytes)
$rng.Dispose()
[BitConverter]::ToString($bytes).Replace('-', '')
```

Copy that output into `DASHBOARD_SESSION_SECRET`. Keep the client secret and session secret private. In **Developer Portal → OAuth2 → Redirects**, add this exact URL for the local setup:

```text
http://127.0.0.1:8787/auth/callback
```

`localhost` means the same computer that runs VoidBot. If VoidBot later runs on the Raspberry Pi and you want to open the page from another device, use a private HTTPS address and reverse proxy, then set `DASHBOARD_BASE_URL` to that exact address and add its `/auth/callback` URL to Discord. Keep `DASHBOARD_HOST=127.0.0.1` until that private HTTPS route is ready.

## 2. Create the database tables

The bot project is inside `VoidBot_Security_Hardened`. If PowerShell currently shows `C:\Users\robin\OneDrive\Desktop\VoidBot>`, enter the project folder first:

```powershell
cd .\VoidBot_Security_Hardened
```

Then, from the `VoidBot_Security_Hardened` folder, preview the database changes:

```powershell
.\node_modules\.bin\prisma.cmd db update --dry-run
```

It should show additive changes for XP rewards, event RSVP, giveaways, applications, wallet items, giveaway winner history, scheduled prompts, music queue persistence, trivia scores, and new per-server dashboard settings. If that looks right, apply them and update the database reference:

```powershell
.\node_modules\.bin\prisma.cmd db update --advance-ref db
```

The project's Prisma config reads `DATABASE_URL` from `.env`. If you prefer to apply SQL through `psql` or your database provider's query editor, apply [`migrations/20261127_suggestions.sql`](migrations/20261127_suggestions.sql), [`migrations/20261127_community_features.sql`](migrations/20261127_community_features.sql), [`migrations/20261128_feature_pack_1_5.sql`](migrations/20261128_feature_pack_1_5.sql), [`migrations/20261128_dashboard_audit.sql`](migrations/20261128_dashboard_audit.sql), [`migrations/20261128_music_trivia.sql`](migrations/20261128_music_trivia.sql), and [`migrations/20261128_release_settings.sql`](migrations/20261128_release_settings.sql) in order.

## 3. Give VoidBot channel access

In `#suggestions`, make sure VoidBot can **View Channel**, **Send Messages**, **Embed Links**, and **Read Message History**. Members need to be able to use `/suggest` and view the messages and vote buttons.

## 4. Restart and register the command

From the project folder, run:

```powershell
npm run deploy
npm run build
npm start
```

For development, use `npm run dev` instead of `npm start`. Once the bot is online, open `http://127.0.0.1:8787/suggestions`, `/moderation`, `/members`, `/community`, or `/settings` on the same computer. Members supports search and role filtering; click a name for their profile. Moderation includes recent audit history. The Community page manages active giveaways, upcoming events, pending staff applications, and shop items. Settings changes require Manage Server. Members can submit ideas using the panel button in `#suggestions` or `/suggest`.

The bot already requests the **Server Members Intent** in its code. If the member list cannot load, confirm that **Server Members Intent** is enabled in **Developer Portal → Bot → Privileged Gateway Intents**, then restart VoidBot.

## 10. Dashboard audit history

The **Audit** page at `/audit` records changes made through the dashboard: settings and economy configuration, moderation actions, suggestion decisions, giveaway/event actions, and staff application decisions. It shows up to the latest 200 records. Reviewers need **Manage Server** or **Moderate Members**. Dashboard OAuth access is still limited to the configured staff roles.

Before using the page, apply the schema change with the same `prisma db update --dry-run` and `prisma db update --advance-ref db` commands above, then rebuild and restart VoidBot. Alternatively, apply [`migrations/20261128_dashboard_audit.sql`](migrations/20261128_dashboard_audit.sql) directly to PostgreSQL. If the page reports that the audit table is unavailable, the migration has not been applied to the database in `.env`.

## 11. Music in voice channels

After applying the new music and trivia database migration, deploy `/music` and `/trivia` with `npm run deploy`, then rebuild and restart VoidBot. A member can start a session by joining a regular voice channel and posting a supported track link in chat; the first link's author becomes the session DJ. They can also use `/music start` from any text channel while in voice. Music videos and songs longer than five minutes are skipped or rejected; live and direct audio streams without duration metadata cannot be checked. Use `/music random genre:<genre>` to pick a popular result or `/music random-queue genre:<genre>` to shuffle up to 20 playable YouTube results. `/music remove position:<number>` removes your own upcoming song; the DJ can remove any song, shuffle with `/music shuffle`, or clear upcoming tracks with `/music clear`. The current song keeps playing when the DJ clears the queue. The panel is posted in the text channel where the session starts, and music links and random requests are only accepted there. VoidBot deletes each queued link message after confirming it was added, so it needs **Manage Messages** in that channel. Members can add YouTube videos and playlists, SoundCloud tracks, or direct audio URLs ending in a supported audio extension. The upcoming queue is saved in the database; after a restart, a member can run `/music start` in voice to reconnect and resume the saved tracks. If a song was interrupted during shutdown, it resumes from the beginning. Staff can view the live track, queue, artwork, voice channel, and session DJ at `/music` on the dashboard.

Use `/trivia start` to post a 60-second button round. Each member gets one answer; correct answers add one persistent Trivia Point. `/trivia leaderboard` shows the server's top ten.

VoidBot needs **Connect** and **Speak** in the voice channel, plus **View Channel** and **Send Messages** in channels where it should recognize and acknowledge links. **Manage Messages** is needed for the automatic deletion of successfully queued link messages. The **Message Content Intent** must be enabled in Developer Portal → Bot → Privileged Gateway Intents; VoidBot already requests it in code. The bot uses FFmpeg to handle audio streams. The session ends when the DJ stops it or after three minutes with an empty queue; the queue is held in memory and clears when the bot restarts. SoundCloud playlists, Spotify links, and radio URLs without a direct audio file extension are not supported.

The installed YouTube extractor supports Node.js 22.22.2+, 24.15.0+, or 26+. Use Node.js 22.22.2 or newer on the Raspberry Pi when you move VoidBot there. The `npm start` and `npm run dev` scripts set Node's HTTP response-header limit to 32 KiB so YouTube's large response headers do not break playback.

## 12. Per-server dashboard settings

The Settings page now controls the Void server's feature switches, moderation protections and warning thresholds, blocked terms, music duration and link cleanup, ticket staff/channel/timing settings, dynamic voice channels and room limit, suggestions, announcements, onboarding roles, XP, rewards, and shop items. Channel and role selections are saved against the server ID in the database. Existing `.env` channel and role values are used to seed the current settings until you edit them in the dashboard.

Apply the additive `20261128_release_settings.sql` migration (or use the Prisma database update steps above), rebuild, and restart. The Dashboard still targets the single `GUILD_ID` set in `.env` and keeps the current Zerocore staff access rule. A public release will need a server picker and general Manage Server authorization, plus a hosted OAuth callback and an install flow. Bot tokens, database credentials, Discord OAuth secrets, and the GIPHY API key stay in `.env` as deployment secrets.

## 5. Moderation dashboard permissions

No extra database migration or slash-command deployment is needed for the Moderation page or member profiles. Profiles read existing XP and warning records. Give VoidBot and the staff roles that should use each tool the matching Discord permissions:

- **Moderate Members** to view warnings/timeouts, warn a member, clear warnings, or apply/remove a timeout.
- **Kick Members** to kick a member and view recent kick records.
- **Ban Members** to view bans, ban members, or unban them.
- **View Audit Log** to view recent kick records. Discord only retains a limited audit-log history; the dashboard shows the latest 30 kick entries available.

VoidBot also needs those permissions for the corresponding actions and lists. The page hides actions the signed-in staff member cannot use and reports when the bot lacks a required permission. Kicks cannot be reversed; the kick list is history from Discord's audit log.

## 6. XP and leaderboard

XP defaults to a random 10–20 XP once per member per minute. Use `/config xp` to adjust XP, cooldown, and excluded channels; `/config xp-reward` sets or removes a role reward at a level. The dashboard Settings page offers the same XP controls and role rewards. `/rank` and `/leaderboard` show levels and XP.

## 7. New community and XP controls

- `/giveaways list` shows active giveaways. `/giveaways cancel` stops one without drawing. `/giveaways reroll` draws a new winner from an ended giveaway without selecting a previous winner. `/endgiveaway` remains available to close one early and draw its winners.
- `/config xp` can set a bonus role and a multiplier percent (200 means double XP). `/xpadmin add` and `/xpadmin remove` adjust a member's XP; these require Manage Server.
- `/poll` accepts an optional `duration-minutes` value to close voting and freeze results.
- `/trivia` posts an interactive question. `/prompt schedule` posts a conversation starter at a future time; scheduled prompts are saved in the database and survive a restart. `/prompt cancel` cancels one by its returned ID.
- `/config protection` can set prohibited-language handling to delete, warn, or timeout. `/config warnings` sets warning escalation thresholds; repeat spam violations also follow those configured thresholds. VoidBot needs Manage Messages to delete filtered/spam messages, Moderate Members for timeouts, Kick Members for automatic kicks, and Ban Members for automatic bans.

## 8. Events, applications, and economy

- **Events and giveaways:** staff with **Manage Events** can use `/event` and `/giveaway`. The bot needs permission to view and send messages and embed links in the channel where each command is used. Giveaways draw winners automatically when their timer expires. Manage them from `/community` in the dashboard or with giveaway commands.
- **Staff applications:** create a private staff-only text channel, then set it with `/config channels applications:#channel` or on the dashboard Settings page. The bot needs View Channel, Send Messages, and Embed Links there. Applicants use `/apply`; reviewers need **Manage Server** to accept or decline. Accepting an application does not automatically grant a staff role.
- **Void economy:** members can use `/balance`, `/daily`, `/work`, and `/give`. `/shop add` or the dashboard Settings page configures safe role rewards; `/shop list` and `/buy` let members browse and purchase. The default daily reward is 100 Void; work pays 20–60 Void once per hour.
- **Social commands:** `/8ball`, `/coinflip`, `/roll`, `/choose`, and `/afk` are available to members. AFK status is held in memory and resets when the bot restarts.
- **GIFs:** Set `GIPHY_API_KEY` in `.env` to enable `/gif`. Get a beta API key from the [GIPHY developer dashboard](https://developers.giphy.com/dashboard/); beta keys are limited to 100 API calls per hour. `/gif` posts a random G-rated GIF, while `/gif search: ...` returns a random GIF matching the phrase. The bot includes GIPHY attribution in the embed.

## 9. Member onboarding

Use the dashboard Settings page to select a welcome channel, the **Unverified** role for new members, and the **Resident** role granted after rule acceptance. These role settings are stored per server. The startup resync also reads these saved settings, rather than depending only on environment variables.

Run `/setup` in the channel where the rules panel should appear. New members get the Unverified role and a welcome message with links to the rules, role-selection, and general channels when those channels use the standard names. They click **I AGREE & ENTER** on the rules panel, then choose their interests and join the conversation. The bot needs **Manage Roles** with both verification roles positioned below its own highest role, and **View Channel** plus **Send Messages** in the welcome channel.
