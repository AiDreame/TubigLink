# Admin dashboard in Discord

The existing support bot (`scripts/discord-bot.mjs`) also works as a private
admin dashboard. Admins type slash commands in your Discord server and get
answers only they can see. A summary is posted to an admin channel every
morning.

## Commands

| Command | Shows |
|---|---|
| `/stats [period]` | Orders, delivered value, online payments, failed payments, new customers and stations, totals, and what needs attention. Period: today (default), 7 days, 30 days, all time. |
| `/attention` | Documents to review, stations awaiting approval, open disputes, open support tickets, payouts to approve. |
| `/orders [status]` | The 15 most recent orders, optionally filtered by status. |
| `/station query` | Look up a station by name, slug or phone: status, owner, orders, delivered value, documents pending. |
| `/user phone` | Look up a user by phone: role, orders, spend, last order. |
| `/disputes` | Open disputes, flagging ones where the station's response is overdue. |
| `/failed-payments` | The latest failed payments. |

All commands are read-only. Approving or rejecting documents still uses the
buttons on the document posts.

## Who can use it

Only members with the role in `DISCORD_ADMIN_ROLE_ID` can run the commands or
click the document Approve/Reject buttons. The bot checks the role, and the app
checks it again. Without `DISCORD_ADMIN_ROLE_ID` set, the commands and the
document buttons refuse everyone.

## Setup (about 5 minutes)

1. In Discord, create a role (for example **TubigLink Admin**) and give it to
   your admins. Turn on Developer Mode (User Settings → Advanced), then
   right-click the role → **Copy Role ID**.
2. Optional: create a private `#admin` channel for the daily summary, give the
   bot permission to post there, and copy its channel ID.
3. Add to the environment of both the app and the bot:

   ```
   DISCORD_ADMIN_ROLE_ID="<role id>"
   DISCORD_GUILD_ID="<server id>"            # already set if ticket channels work
   DISCORD_ADMIN_CHANNEL_ID="<channel id>"   # optional, daily summary
   DISCORD_DAILY_SUMMARY_HOUR="8"            # optional, Philippine time
   ```

4. Restart the app, then restart the bot (`node scripts/discord-bot.mjs`). On
   start the bot logs `registered 7 admin slash commands`.
5. In Discord, type `/stats`.

The commands are hidden by default from members without **Manage Server**.
To show them to your admin role, go to Server Settings → Integrations →
the bot → choose the role. The role check still applies either way.

## Daily summary

When `DISCORD_ADMIN_CHANNEL_ID` and `DISCORD_BOT_TOKEN` are set, the app posts
the last 7 days' numbers to that channel once a day, at
`DISCORD_DAILY_SUMMARY_HOUR` Philippine time. It runs inside the app's
maintenance scheduler (every 10 minutes). If the app restarts after the posting
hour, that day's summary may be posted again.

## Where the code is

- `src/lib/discord-admin.ts`: command definitions, replies, daily summary
- `src/lib/admin-stats.ts`: the metrics, shared with the web admin dashboard
- `src/app/api/webhooks/discord/route.ts`: `admin_commands` / `admin_command` actions
- `scripts/discord-bot.mjs`: slash command registration and handling
