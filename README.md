# Team Draft

Captains bid credits on players to build their teams. Every player is open for bidding at once, the top bid on each player is visible to everyone, and one countdown closes the round. When it hits zero, each player goes to their top bidder.

## How a draft runs

1. **Create** (home page): enter captains, players (one per line, with an optional note after a comma, like `Rafi, keeper`) and the rules. You land on the admin page. Bookmark it, because that link is your admin access. The home page also lists the drafts created on that device.
2. **Share links**: the admin page has a private link for each captain and a public board link (good for a TV or projector).
3. **Start bidding**: all players open at once and the clock starts for everyone.
   - A bid must beat the current top bid by at least the "raise by" amount.
   - Credits in a captain's leading bids are held. If they're outbid, the credits come back.
   - Teams stay even. With 21 players and 4 captains, everyone gets 5 and one team can get a 6th. A captain whose team is full can't bid again until someone outbids them.
   - A bid in the last N seconds resets the clock to N seconds (set N to 0 to turn this off).
   - The admin can add time or end the round early.
4. **After the round**, if some players got no bids, the admin can:
   - start another round for just those players (captains keep their leftover credits),
   - place players by hand, or
   - place the rest at random (smallest teams first, free).
   The admin can also take a player off a team with ×, which refunds their price.
5. **Lock the teams**, then copy them as text to paste into your group chat.

## Deploy on Vercel

1. Push this folder to a GitHub repo and import it in Vercel (or run `npx vercel` from this folder).
2. In the Vercel project, open **Storage** and add **Upstash for Redis** (the free plan is plenty), connected to this project.
   This adds the `KV_REST_API_URL` and `KV_REST_API_TOKEN` environment variables. `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` work too.
3. Redeploy so the new environment variables take effect.

Without a database, the deployed app shows "No database is connected" instead of losing data. Drafts expire 30 days after their last change.

## Run locally

```bash
npm install
npm run dev
```

With no Redis variables set, drafts are kept in memory and are lost when the dev server restarts. To use your Upstash database locally, copy its two variables into `.env.local`.

## How it works

- `lib/engine.ts`: all the auction rules (bids, credit holds, roster caps, closing a round, admin actions), as pure functions.
- `lib/store.ts`: Upstash Redis storage. Every write is a compare-and-set on a version number, so two captains bidding at the same moment can't overwrite each other.
- `app/api/drafts/...`: create, read, bid and admin endpoints. Captain and admin secrets are sent as headers and never appear in the public view.
- Pages poll the server once a second. The countdown uses the server's clock, so a phone with the wrong time still shows the right countdown, and bids are checked against server time.
