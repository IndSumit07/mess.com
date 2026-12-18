# Deploy mess.com for personal use

Use one x86-64 Linux VPS for the website, API, Socket.IO and Docker Stockfish 19. Keep MongoDB Atlas as the database. Browser Lite runs on the device viewing the board. This guide uses an SSH tunnel, so you can use the app from your laptop without a domain or a public web port.

## 1. Prepare the VPS and Atlas

- Start with 4 virtual CPUs and 8 GB RAM if you run full reviews often. This is a sizing suggestion. Choose a VM that supports Docker and has a stable outbound IP. Use an unshared VM with a dedicated login and SSH keys.
- Install [Node.js 24 and npm](https://nodejs.org/en/download), [Docker Engine](https://docs.docker.com/engine/install/ubuntu/) and Git. Configure Docker for the account that runs the app. Prefer [rootless Docker](https://docs.docker.com/engine/security/rootless/) with cgroup v2 and systemd for resource limits. Do not expose the Docker socket or open app ports 5000, 5173 or 27017 to the internet. Permit SSH from your trusted IPs.
- In Atlas, [change the database user's password](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/) if it has appeared in chat or logs. Update the URI in your local server/.env too. Keep the same database name to retain your archive. Grant the app read/write access to that database. [Add the VPS outbound IP to Atlas](https://www.mongodb.com/docs/atlas/security/ip-access-list/).
- Wait for any running reviews to finish and stop your laptop backend before starting the VPS backend. Use one running backend per archive.

## 2. Transfer the app and the full engine

Start Docker Desktop on Windows. In PowerShell, replace DEPLOY_USER and VPS_IP with the SSH login and address.

```powershell
Set-Location 'D:\mess.com'
docker image inspect my-stockfish:19 --format '{{.Os}}/{{.Architecture}}'
docker image save --output stockfish19.tar my-stockfish:19
scp .\stockfish19.tar DEPLOY_USER@VPS_IP:
ssh DEPLOY_USER@VPS_IP
```

The inspect command should print linux/amd64. The repository includes Browser Lite and example environment files. The full engine is a separate [Docker image export](https://docs.docker.com/reference/cli/docker/image/save/). Transferring it avoids the project's dependency on a local base image during engine builds.

## 3. Install and configure on Linux

Run these commands in the VPS home directory on the first install. Verify that Node reports v24 and that Docker works for this login.

```bash
node --version
docker info
docker image load --input stockfish19.tar
printf 'uci\nisready\nquit\n' | docker run --rm -i --cpus=4 --memory=2g my-stockfish:19
git clone https://github.com/IndSumit07/mess.com.git
cd mess.com
npm ci
npm test
npm run build
umask 077
if [ ! -e server/.env ]; then
  cp server/.env.example server/.env
  secret=$(node -e "process.stdout.write(require('node:crypto').randomBytes(48).toString('hex'))")
  sed -i "s/^SESSION_SECRET=.*/SESSION_SECRET=$secret/" server/.env
  unset secret
fi
chmod 600 server/.env
nano server/.env
```

Check for Stockfish 19, uciok and readyok before continuing. Edit the existing entries below. Keep the generated SESSION_SECRET, and replace the MongoDB placeholder with your actual Atlas driver URI. Keep VITE_API_URL and VITE_SOCKET_URL unset when building.

```dotenv
MONGODB_URI=REPLACE_WITH_YOUR_ROTATED_ATLAS_URI
HOST=127.0.0.1
PORT=5000
CLIENT_ORIGIN=http://127.0.0.1:5000
LAN_ACCESS_KEY=
SECURE_COOKIE=false
STOCKFISH_IMAGE=my-stockfish:19
STOCKFISH_CONTAINER=
STOCKFISH_CPUS=4
STOCKFISH_THREADS=4
STOCKFISH_HASH=256
STOCKFISH_MEMORY=2g
```

These settings assume a 4-vCPU host and HTTP on loopback inside the encrypted tunnel. Reduce both CPU values on smaller hosts. Check saved engine settings in the app for overrides. Never put secrets in client files. Keep the keys private.

## 4. Start one persistent backend

Run from the extracted mess.com folder as the dedicated login with npm global installs configured for that user.

```bash
npm install --global pm2
pm2 start server/src/server.js --name mess
pm2 logs mess --lines 20 --nostream
curl -fsS http://127.0.0.1:5000/api/auth/profile
pm2 startup
```

Allow time for Atlas to connect. If curl fails, check `pm2 logs mess`, the Atlas IP list and the URI. Follow the command printed by [PM2 startup](https://pm2.keymetrics.io/docs/usage/startup/) to enable boot startup, then run `pm2 save`. Make sure Docker also starts at boot. After changing server/.env, run `pm2 restart mess`.

## 5. Open the site privately

In a separate PowerShell window on the laptop, run the following and leave the window open.

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:5000:127.0.0.1:5000 DEPLOY_USER@VPS_IP
```

Open [mess.com on the private tunnel](http://127.0.0.1:5000/board). The matching port matters because the app validates Host and Origin. Check that the existing archive loads. In Engine, try both Browser · Lite and Server · Full. Run a short game review to verify scoring. Closing the [SSH tunnel](https://man.openbsd.org/ssh.1) ends local access while the VPS continues running. Reconnect using the same command.

The board draft is stored per browser address. To bring a position over from the development site, use **Save position** there before shutting it down, then open the saved position on the deployed site.

## Public access

The current profile picker accepts a public Chess.com username without verifying ownership. A loopback reverse proxy also appears local to the current key check. Do not point a public domain or unauthenticated tunnel at this app. For a personal domain, first add an identity gate for the whole site, API and Socket.IO, configure HTTPS and trusted proxy handling for secure cookies, and update the allowed origin. For multiple independent users, enforce account authentication and profile ownership on the server.
