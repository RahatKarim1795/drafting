# Team Draft

A live player auction for picking teams. Captains share the same pot of credits. Players come up one at a time in random order, and each has a short clock (15 seconds by default) that resets on every bid. When it runs out, the top bidder gets the player for what they bid.

## How a draft runs

1. **Create** (home page): enter captains, players (one per line, with an optional note after a comma, like `Rafi, keeper`) and the rules. You land on the admin page. Bookmark it, because that link is your admin access. The home page also lists the drafts created on that device.
2. **Share links**: the admin page has a private link for each captain (Copy, or Share on phones) and a public board link for a TV or projector.
3. **Start the auction**. Then for each player:
   - A random player from the pool comes up, with a 3–4 second "get ready" before bids open.
   - Captains tap to bid. Each bid must beat the top bid by at least the "raise by" amount and resets the clock.
   - When the clock runs out, the top bidder gets the player. Everyone sees who won before the next player comes up.
   - Nobody bid? That player goes to the back of the line.
4. **Admin controls**: pause and resume at any time (or press P). Resuming gives everyone a fresh clock on the current player. You can also sell the current player now, skip them, or take a player off a team with ×, which refunds their price and puts them back in the pool.
5. **When every player has been up**, deal with the ones nobody bid on: auction them again, place them at random (smallest teams first, free), or place them by hand.
6. **Lock the teams**, then copy them as text for your group chat.

### Rules that keep it fair

- **Even teams.** With 21 players and 4 captains, everyone gets 5 and one team can get a 6th. A captain with a full team can't bid.
- **No all-in bids.** A captain must keep the opening bid for each of their other empty spots, so the max bid is always shown on their screen.
- **Last team standing.** When only one team still has room, the remaining players join it without bidding.

## Deploy on Vercel (free plan is fine)

1. Import the GitHub repo in Vercel.
2. In the project's **Storage** tab, add **Upstash for Redis** (free plan) and connect it to this project. It adds the `KV_REST_API_URL` and `KV_REST_API_TOKEN` environment variables.
3. Redeploy so the new environment variables take effect.

`vercel.json` runs the app's functions in Singapore (`sin1`), next to the Upstash database. If you create the database in another region, change `regions` to match. Otherwise every request crosses the world twice.

### Free plan usage

Every open page checks for updates once a second. An unchanged check reads two tiny Redis keys and returns a few bytes. A 30-minute auction with 4 captains, an admin and a TV board is roughly 11,000 requests and 11,000 Redis commands. The free plans allow 1,000,000 Vercel function calls and 500,000 Upstash commands a month.

Drafts expire 30 days after their last change.

## Run locally

```bash
npm install
npm run dev
```

The dev script runs on Webpack rather than Turbopack, because Turbopack needs Next's native compiler and some Windows security policies block it. Vercel builds aren't affected.

With no Redis variables set, drafts are kept in memory and are lost when the dev server restarts. To use your Upstash database locally, copy its variables into `.env.local`.

## How it works

- `lib/engine.ts`: all the auction rules (bids, clocks, roster caps, credit reserve, admin actions), as pure functions.
- `lib/store.ts`: Upstash Redis storage. Every write is a compare-and-set on a version number, so simultaneous bids can't overwrite each other.
- `app/api/drafts/...`: create, read, bid and admin endpoints. Captain and admin secrets are sent as headers and never appear in the public view.
- There's no background job. When a player's clock runs out, the first page to check in closes that player and puts up the next one. The compare-and-set makes sure that happens exactly once.
- The clocks use the server's time, so a phone with the wrong time still shows the right countdown, and bids are checked against server time.
