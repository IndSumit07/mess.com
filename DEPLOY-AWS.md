# Vercel frontend and one AWS EC2 backend

This is a personal installation. Anyone holding the workspace key can use every saved profile. Keep it private. Replace app.example.org and api.example.org with HTTPS subdomains of the same domain you control. The browser makes credentialed requests to the API and Socket.IO directly. The current Strict cookie requires a [same-site arrangement](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie). Use the custom frontend domain for login. Vercel preview URLs are excluded.

## 1. Prepare EC2

Use an Ubuntu x86-64 EC2 instance. A suggested starting size is 4 vCPUs and 8 GB RAM. Choose a size suited to your review volume. Assign an [Elastic IP](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html) and point the api subdomain's DNS A record to it. AWS charges for public IPv4 addresses. Allow inbound 80 and 443, restrict SSH to your IP and keep 5000, 5173, Docker and MongoDB private.

Install [Node 24 and npm](https://nodejs.org/en/download), Git, [Docker Engine](https://docs.docker.com/engine/install/ubuntu/) and [Caddy](https://caddyserver.com/docs/install) on EC2. Run Node under a dedicated non-root account with access to Docker. Prefer [rootless Docker](https://docs.docker.com/engine/security/rootless/) with systemd and cgroup v2 for resource controls. Verify docker info as that account.

In Atlas, [rotate the database password](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/) shared in chat and update any local copy. Keep the existing database name. Give the database user read/write access to that database and [allow the instance's outbound IP](https://www.mongodb.com/docs/atlas/security/ip-access-list/). Wait for local reviews to finish and stop the local backend before starting EC2. Run only one review worker per database.

## 2. Transfer the application

Start Docker Desktop. From PowerShell, substitute your SSH key location, account and EC2 IP. Keep the private key and image archive outside the repository.

```powershell
Set-Location 'D:\mess.com'
docker image save -o stockfish19.tar my-stockfish:19
scp -i C:\keys\ec2.pem .\stockfish19.tar ubuntu@EC2_IP:
ssh -i C:\keys\ec2.pem ubuntu@EC2_IP
```

On EC2, use the following for a fresh install. The repository already contains Lite. The image tar supplies the full engine including its base layers.

```bash
docker image load -i stockfish19.tar
printf 'uci\nisready\nquit\n' | docker run --rm -i --cpus=4 --memory=2g my-stockfish:19
git clone https://github.com/IndSumit07/mess.com.git
cd mess.com
npm ci --omit=dev --workspace server
umask 077
test ! -e server/.env && cp server/.env.example server/.env
chmod 600 server/.env
node -e "for (let i=0;i<2;i++) console.log(require('node:crypto').randomBytes(48).toString('hex'))"
nano server/.env
```

Confirm Stockfish 19 and readyok. Use the first random value as the session secret and the second as your private login key. Edit the existing entries in server/.env. Keep all other defaults. Reduce both CPU values on smaller instances.

```dotenv
HOST=127.0.0.1
PORT=5000
PUBLIC_API_ORIGIN=https://api.example.org
CLIENT_ORIGIN=https://app.example.org
SECURE_COOKIE=true
SESSION_SECRET=REPLACE_WITH_FIRST_RANDOM_VALUE
LAN_ACCESS_KEY=REPLACE_WITH_SECOND_RANDOM_VALUE
MONGODB_URI=REPLACE_WITH_ROTATED_ATLAS_URI_INCLUDING_DATABASE
STOCKFISH_IMAGE=my-stockfish:19
STOCKFISH_CPUS=4
STOCKFISH_THREADS=4
STOCKFISH_HASH=256
STOCKFISH_MEMORY=2g
```

Use exact origins without a trailing slash. PUBLIC_API_ORIGIN enables the HTTPS proxy checks and requires the private key even for loopback logins. Keep this file out of version control. Start from the mess.com folder with a user-writable npm global prefix.

```bash
npm install -g pm2
pm2 start server/src/server.js --name mess
pm2 logs mess --lines 20 --nostream
pm2 startup
```

Follow the command displayed by [PM2 startup](https://pm2.keymetrics.io/docs/usage/startup/), then run `pm2 save`. Check that Docker starts at boot too. After environment file changes use `pm2 restart mess`.

## 3. Set up the HTTPS proxy

Use this site block in /etc/caddy/Caddyfile, replacing the hostname. Caddy must be the direct proxy to Express, on the same instance. It handles TLS, [forwarded headers and WebSocket upgrades](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

```caddyfile
api.example.org {
    reverse_proxy 127.0.0.1:5000
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -i -H 'Origin: https://app.example.org' https://api.example.org/api/auth/profile
```

Expect HTTP 200, the exact frontend origin in the CORS headers and "remote":true. Stop if remote is false. A request with an unrelated Origin should return 403.

## 4. Deploy on Vercel

Import [IndSumit07/mess.com](https://github.com/IndSumit07/mess.com) from GitHub. Use the directory containing vercel.json, package-lock.json, client, shared and server as the project root. The included [Vite configuration for Vercel](https://vercel.com/docs/frameworks/frontend/vite) runs npm ci and npm run build and publishes client/dist with SPA routing. Use Node 24. Set these two public production variables before building.

```dotenv
VITE_API_URL=https://api.example.org/api
VITE_SOCKET_URL=https://api.example.org
```

Keep secrets exclusively on EC2. Add app.example.org under Vercel Domains, apply the DNS records it displays and deploy. Redeploy after changing either build variable.

## 5. Verify

Open https://app.example.org/board. Confirm that the key field appears, a wrong key is rejected, and login survives a refresh. Verify the existing archive, live lines in Browser · Lite and Server · Full, and progress during a full game review. If login fails, check both HTTPS domains, CORS, cookies and PM2 logs. Check the Socket.IO connection to api.example.org for missing live updates. Browser-only board drafts remain on the old origin. Save important positions to MongoDB before switching.
