# mess.com

A private chess archive and review workspace for Windows. Connect a public Chess.com username, import completed games, and analyze them with Stockfish 19 in your browser or on the server. The browser engine is included. Use this for training and completed games only.

## Deployment

The current Vercel + Render deployment runs Stockfish in the browser. See Browser game reviews below. For other deployments, follow [Vercel and AWS EC2](DEPLOY-AWS.md) for a split deployment or [private VPS](DEPLOY.md) for SSH-only access. Keep credentials in the server environment.

## Start on this laptop

Start Docker Desktop with Linux containers. On a new checkout, follow Fresh installation below to create your server environment file. Keep it private. If a credential has been shared in chat or logs, rotate it in Atlas, update `server/.env`, and restart Node.

```powershell
Set-Location 'D:\mess.com\chess-scope'
npm.cmd run dev
```

Open [mess.com](http://localhost:5173). Enter a username and choose **Continue**. The newest archives appear first. Use **Sync Games** to check for updates. Click **Analyze** in My Games to open a board, then **Analyze game** to queue a full review. To check a single position, choose **Engine** and **Analyze position**. A 90-day HTTP-only session cookie remembers the selected profile. Use the avatar to switch or sign out.

The standalone **Analysis Board** automatically remembers the position, move history, current variation, orientation and live analysis toggle for each profile in this browser. It reopens at the exact move you left, with playback paused. **New board** deliberately resets it. Opening a game review leaves your standalone board untouched. Use **Save position** to keep a permanent copy in MongoDB or open it on another device. Browser drafts are specific to the site address and port and disappear if you clear site data.

For normal use without Vite, stop development with Ctrl+C and run the following. Node serves the built site and API together at [127.0.0.1:5000](http://127.0.0.1:5000).

```powershell
npm.cmd run build
npm.cmd start
```

## Fresh installation

1. Install Node.js 24 with npm and Docker Desktop. Run Node directly in Windows. Verify `docker image inspect my-stockfish` succeeds. The local Stockfish 16 image stays available as the base for a separate Stockfish 19 tag.
2. In the project directory run `npm.cmd ci`. npm workspaces install both packages. Run `npm.cmd run engine:19` to build and verify the local engine image on an x86-64 PC with Docker Desktop and tar. Use `npm.cmd` in PowerShell if script execution policy blocks `npm.ps1`.
3. On a fresh checkout only, copy the server example. Generate a random session secret and replace the placeholder in your editor. Never overwrite an existing environment file.

```powershell
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

4. Set `MONGODB_URI` in `server/.env` to your Atlas driver URI, with the database name before any query string. For example, `mongodb+srv://USER:ENCODED_PASSWORD@YOUR_CLUSTER/chessscope?retryWrites=true&w=majority`. Use a database user with read/write privileges for this database. Permit the laptop's current public IP in Atlas. Do not permit all IPs. Never put the URI or session key in a Vite variable. A local alternative for offline storage is `npm.cmd run db` and the example localhost URI. The optional MongoDB Compose service publishes only to loopback and persists in a named volume. Stop it with `docker compose stop mongo`.
5. Keep `HOST=127.0.0.1` for desktop-only operation. This is the default when omitted. The example shows the bind address for LAN use. Leave `LAN_ACCESS_KEY` empty for local-only access. Set `CHESSCOM_USER_AGENT` to identify your installation. Run `npm.cmd run dev`.

The client defaults to port 5000 on the browser's hostname in development and the current origin after a production build. For custom endpoints see `client/.env.example`. Explicit Vite variables are compiled into the build. Avoid setting a localhost override for phone access. Restart Vite after configuration changes. Rebuild for production.

## Phone on trusted Wi-Fi

Username selection does not verify account ownership. All users of the same private installation who can select a profile can access its saved data. Keep access limited to your own devices. Use only a trusted private network. Plain HTTP does not encrypt the LAN key or cookie. Prefer an encrypted private network such as Tailscale for access away from the laptop. Never use public port forwarding, expose the Docker socket, or publish this app as a public site.

1. Run `ipconfig` and find your laptop's Wi-Fi IPv4 address. The example below uses `192.168.1.23`. Replace it everywhere. Generate another distinct random secret using the command above for `LAN_ACCESS_KEY`. Set these values in `server/.env`.

```dotenv
HOST=0.0.0.0
PORT=5000
CLIENT_ORIGIN=http://localhost:5173,http://127.0.0.1:5173,http://192.168.1.23:5000,http://192.168.1.23:5173
LAN_ACCESS_KEY=
```

2. Fill the empty key with your secret. Remote connections are denied until a key of at least 20 characters is configured. Keep the generated value on trusted devices only. Set `SECURE_COOKIE=true` when using direct HTTPS. Leave it false for HTTP.
3. For the recommended built site use `npm.cmd run build` and `npm.cmd start`. In an administrator PowerShell window, allow only the required port on the Private network profile. Where possible replace LocalSubnet with the phone's specific IP.

```powershell
New-NetFirewallRule -DisplayName "mess.com private" -Direction Inbound -Protocol TCP -LocalPort 5000 -Profile Private -RemoteAddress LocalSubnet -Action Allow
```

4. Open `http://192.168.1.23:5000` on the phone. Enter your username and the private workspace key. The key protects the installation and is unrelated to your Chess.com password. For development, Vite binds to `0.0.0.0:5173`. Allow port 5173 separately on the same restricted network if needed, run `npm.cmd run dev`, then use that port on the phone. The API, socket, and browser must use the same hostname. Set both `VITE_API_URL=http://192.168.1.23:5000/api` and `VITE_SOCKET_URL=http://192.168.1.23:5000` if overriding automatic detection.
5. To turn off LAN access, blank the LAN key, restore loopback binding, restart Node, and run `Remove-NetFirewallRule -DisplayName "mess.com private"` for the rule you created. Rotate the session secret to invalidate existing sessions. For Tailscale, bind to your private adapter, allow only its addresses, set matching origins and keep device access controls restrictive.

## Engine

### Live board analysis

Open **Analysis Board → Engine**. The selected engine is remembered in this browser.

- **Browser · Lite** is the default. The first search loads Stockfish 19 Lite from the app into a single Web Worker. The WebAssembly binary is about 1.85 MB. The engine uses one thread and 16 MB of hash memory. Lines stream as the search runs. The search stops at the configured depth or time limit, capped at 750 ms per position. The worker closes after a minute of inactivity. Browser speed and the compact network can change evaluations and quick tags.
- **Server · Full** uses the configured Docker engine. Use it for deeper live searches. When a server engine is enabled it handles full reviews and batch work, regardless of the live board setting.

Lite computes position lines and quick tags on this device. The app still uses the backend for profiles, settings, archives and explicit saves. If Lite fails to load, choose **Retry analysis** or switch to **Server · Full**. A browser failure never sends a position to the server automatically.

The unmodified single-thread Lite files come from [Stockfish.js v19.0.2](https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.2). See the [corresponding source and build instructions](https://github.com/nmrugg/stockfish.js/tree/v19.0.2) and [GPLv3 license](client/public/stockfish-19.0.2/COPYING.txt). Serve the files together from the same origin with the WebAssembly MIME type `application/wasm`. The bundled Express app already does this.

### Browser game reviews

With `VITE_BROWSER_ONLY=true` on the client and `BROWSER_ONLY=true` on the backend, open a game under **My Games** and click **Analyze game**. The review follows the archived main line. Leave the board open until it finishes. **Stop** cancels calculation. **Retry save** resubmits a finished review without running the engine again. Reanalyzing replaces the saved review when the new one is saved. Batch jobs require the server engine.

The first fresh Stockfish 19 Lite worker evaluates the game with the same Accuracy Lab settings and restricted searches described below. The second uses one thread, 16 MB hash, the board's target depth, at most 1.5 seconds per position, and the same comparison rules as the server. The authenticated API validates move order and legal continuations against the saved PGN, then applies the existing accuracy and grading code and stores the result. Identical formulas can give different scores and labels when Lite and full Stockfish evaluate a position differently.

To exercise the browser review in the offline integration test, set both environment variables above before building the client and running `node server/tests/localReview.js`. This test requires a local MongoDB instance and Chrome.

### Server configuration

mess.com uses [Stockfish 19](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19). The build script downloads the official Linux x86-64 universal binary archive, verifies its pinned SHA-256 checksum, and builds `my-stockfish:19` over your original image. It checks the version and UCI readiness. Set `STOCKFISH_IMAGE=my-stockfish:latest` in `server/.env` and restart the backend to use the previous engine. Existing reviews keep their recorded engine version until you choose Reanalyze game.

The Node process spawns Docker with fixed arguments and no shell. Default launch is `docker run --rm -i --cpus=8 --memory=2g my-stockfish:19`. For an already running container with a Stockfish executable at `/usr/games/stockfish`, set `STOCKFISH_CONTAINER=stockfish`. The server checks the running state before using `docker exec -i`. Leave it empty for the normal image mode. The engine is CPU-only.

| Preset | Depth | Threads | Hash |
| --- | ---: | ---: | ---: |
| Quick | 14 | 4 | 128 MB |
| Balanced (default) | 18 | 8 | 512 MB |
| Deep | 22 | 8 | 512 MB |
| Custom | 1–26 | 1–8 | 16–512 MB |

The default time cap is 15 seconds **per position**, adjustable from 100 ms to 120 seconds. A long game at high depth can take many minutes. Search ends on the first limit reached. Actual depth is recorded. Interactive analysis follows the board and defaults to three principal variations. Full reviews use one variation and a single persistent engine. Interactive work can interrupt a bulk search and the worker retries the interrupted position. Superseded interactive requests abort. The connection indicator stays Connected while the UCI process is healthy, including between moves. The board shows position analysis and game review progress separately. Engine health and live SAN lines use Socket.IO with session-specific rooms and request IDs.

Use Settings to change defaults, inspect diagnostics, or restart Stockfish. Check `docker info` and `docker image inspect my-stockfish:19` if offline. To test manually run the default Docker command and type `uci`, `isready`, `position startpos`, `go depth 6`, then `quit` after the best move. If a container crashes the next search attempts to start it again. On shutdown Node sends stop and quit. Only run one backend worker per database.

## Analysis method

Run **Analyze game** on a completed game. Every evaluated move gets one label, a short explanation, and a badge beside the notation and on the destination square. **Review** shows both players' totals. Click a count to cycle through its moves. On the standalone Analysis Board and in new variations, live analysis tags moves automatically. With live analysis paused, click **Tag moves** for a single pass. Quick tags use two lines up to depth 12. The per-position cap is 200 ms in Lite and 500 ms on the server.

The worker replays PGN with chess.js, retaining the initial FEN and UCI history. Full reviews reuse the next position's score as the played move's evaluation. Stockfish scores are normalized to White for display, then to the mover for grading. The evaluation bar follows the board orientation. Checkmate is decisive. Terminal draws score zero. A resignation can leave a nonterminal position.

### Move tags

The names and default grading bands follow [Chess.com's published classifications](https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant-etc). The expected-score model, tactics, artwork and opening lookup are independent. Stockfish depth and the local estimates can produce different results from Chess.com.

For the default **Expected score** setting, the base curve is `P(cp) = 1 / (1 + exp(-0.00368208 * cp))`. Multiply each mover-relative evaluation by `1 + (rating - 1500) / 5000` before applying the curve. Rating is limited to 400 through 2600, with 1500 used when unavailable. Loss is the nonnegative drop in expected score. The top move and the only legal move receive zero loss.

| Ordinary tag | Expected score lost |
| --- | --- |
| Best | 0 |
| Excellent | Above 0 and below 0.02 |
| Good | 0.02 to below 0.05 |
| Inaccuracy | 0.05 to below 0.10 |
| Mistake | 0.10 to below 0.20 |
| Blunder | 0.20 or higher |

The following labels can take precedence over the ordinary grade.

- **Book** recognizes established opening moves through move 20 with a loss below 0.05. The included position index uses [Lichess chess-openings](https://github.com/lichess-org/chess-openings) under CC0. Regenerate with `node server/scripts/openings.js`.
- **Brilliant** highlights a potential sound piece sacrifice. The detector looks up to five captures ahead on the offered square. It recognizes a net cost of two or more material points. A piece offer costing one point can also qualify when recapturing gives check, as in a bishop for two pawns that exposes the king. The move must be best or close, maintain a viable position, and pass a check for other winning options. This requires depth 10 or higher. The Brilliant Moves page lists your detected moves separately from the personal bookmarks created with **Save as Brilliant**.
- **Great** highlights a critical best move that exploits an error, saves the position or substantially outperforms the next choice. A short two-line comparison supplements eligible full-game positions. Older saved reviews use their original scores and may lack this comparison. Use **Reanalyze game** for a fresh search.
- **Tricky** flags a Good move or Inaccuracy with a fork, mate threat or sacrifice absent from the best line's first move. Simple recaptures and retreats are excluded. This heuristic does not measure human move rarity.
- **Miss** identifies a winning opportunity lost immediately after an opponent's mistake.

Forced moves and checkmates receive Best. Allowing a new forced mate with a non-best move receives Blunder unless a Miss takes priority. Settings also offers **Centipawn loss** with configurable cutoffs of 16, 50, 100 and 200 cp for Good through Blunder, plus mate and winning-chance adjustments.

### Accuracy and navigation

Centipawn loss measures deterioration with extreme evaluations clipped at +/-1,000 and loss capped at 1,000 cp. Forced moves, the first choice and retaining mate of the same sign have zero centipawn loss.

**Accuracy Lab** uses the supplied JavaScript export in `server/src/services/accuracyLab.cjs` unchanged. The model is run `0c3a6bbf82867c79b6a51df0375ffce7cce262fdc9f15a7c8c1023f21b44fb5f`. The app calculates the scores for White and Black independently. Game sync discards any external accuracy fields. The review worker makes no Chess.com request.

- Full reviews start a separate Stockfish 19 scoring pass with one thread, 256 MB hash, MultiPV 1, WDL enabled, a 4,000-node limit per search and a 120-second timeout. The lab's restricted search of the played move is repeated to prime the hash. The scorer uses the best evaluation before and after each move. The engine starts fresh for each game, so a different engine version or pre-existing hash state in another application can change its inputs.
- `server/src/services/accuracy.js` converts centipawns and signed mate distances from White's perspective to the mover's. A terminal checkmate is encoded as a signed mate in one. The exported function receives unscaled centipawns. Tags and variations retain the configured depth and grading rules. The 0.8 Stockfish 19 adjustment is confined to the expected-score calculation for move tags.
- The formula calculates a logistic expected score at k = 0.0018258436906501221. The loss L is the positive drop in expected score or zero for the engine's first choice. Each move earns 100 * exp(-12.003650725621878 * L). The weight of a forced move is exp(-2.9999999999999516). Other moves have weight 1.
- The player's score uses the weighted power mean with exponent 0.5266298996289915. The fitted floor of -22.436577682768245 is applied once after aggregation, followed by clipping to the range 0 through 100. The database retains the full result. The game list and review display up to two decimals. A player with no moves has no score.
- Older reviews use the same function on their saved evaluations without overwriting the original database documents. **Reanalyze game** runs the fitted search and saves its inputs. Matching the exported model exactly does not imply identical scores to Chess.com.

The biggest probability drop above five percentage points is the turning point. Use **Review mistakes** to navigate the game and click a proposed line to explore a variation. Arrow keys step through moves, Home and End jump, and Escape exits the expanded board. Right-click marks squares.

## Data and operation

- `server/src/services` handles sequential public API requests, HTTP 429 retries, synchronization, review jobs, classification and statistics. New profiles fetch every archive newest first. Later syncs check missing months and the latest two with ETag and Last-Modified validators. Unique per-profile game IDs prevent duplicates. Successful imports remain available if a later archive fails. Retry Sync Games after an interruption.
- My Games includes archived variants. Only completed standard chess games are eligible for engine review. Statistics use standard games and UTC date buckets. Official profile ratings are separate from historical rating changes computed from the first and last rated entries in the period. A per-game delta is shown only for explicit rating difference metadata. Missing ratings, accuracy and unclassified openings stay unavailable. The personal explorer groups the first 40 plies of imported games by SAN sequence.
- `shared` contains the UCI parser, position helpers, grading rules, tactical checks and opening book used by both engines.
- `server/src/engine` contains process management, presets and scheduling. Position results use bounded in-memory caching keyed by version, settings, initial FEN and moves. MongoDB stores the latest completed review per profile and game with settings and algorithm versions. A failed or cancelled replacement keeps the previous review. Jobs save progress after each ply and resume from checkpoints on restart. Engine changes reset partial work.
- `server/src/models` defines users, games, analyses, brilliant moves, jobs, saved positions and monthly validators. Session documents use a separate collection. PGN, personal notes and engine data reside in the configured MongoDB database, including Atlas when selected. Stockfish runs locally on the device or server you select. Settings exports reviews and brilliant moves as JSON. Export before clearing analyses. Keep independent database backups for full restoration.
- `server/src/routes/api.js` defines the JSON API under `/api`. Errors return an `error` string. Collection routes use `page` and `limit` and return items, total, page and limit. PGN downloads return text. Requests use the selected profile from the server-side session. Host/origin checks, resource bounds, rate limiting and input validation protect the private application.
- `client/src` contains the React routes, shared board and chart components, persisted browser appearance settings, and query and socket clients. Sculpted is the default original vector piece set. Switch styles under Settings → Appearance → Pieces. The classic pieces ship with react-chessboard under MIT (see `client/public/react-chessboard-license.txt`). Type uses the device's Unicode chess glyphs. The mess.com mark is original. The welcome illustration was created for this project. Public profile avatars come from Chess.com.

## Verification

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run db
npm.cmd run smoke
npm.cmd run test:browser
docker compose stop mongo
```

Run `npm.cmd run build` followed by `node server/tests/localReview.js` to check the browser engine, recovery, engine switching and independent scoring with synthetic data and external web access blocked. The test needs the local Stockfish image, a local MongoDB on port 27017, Chrome and a configured session secret.

Unit tests cover PGN/FEN handling, promotions, repetition, UCI parsing, perspective, scoring, archive validators, rate-limit backoff and priority cancellation. The smoke and browser tests use randomly named, disposable databases on localhost port 27017, regardless of the configured Atlas URI. They require the Docker engine image, an internet connection, the public Chess.com test profile and a configured session secret. The browser test uses installed Chrome in headless mode, exercises real desktop and phone-width workflows, and writes local screenshots to ignored `screens/`. The public archive may change. Test depths are deliberately low. No sample games are seeded into the workspace.

If the site cannot connect, check the backend terminal, the Atlas allowlist, URI password encoding, Docker Desktop and the origins in `server/.env`. Restart Node after changing server variables. For a port conflict close the previous instance or update the port, origins and client endpoints together.
