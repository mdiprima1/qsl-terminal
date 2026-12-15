# Running QSL Terminal on a server

The terminal is one Python process. Run it on the server, keep it on the local network interface, and let a web server in front of it handle the address, encryption and login. The terminal itself has no login: anyone who reaches it uses your EODHD calls.

The steps below match the setup QSL runs: Ubuntu, nginx in front, the terminal served under the path `/terminal/`. Every page and data request uses relative addresses, so the terminal works under any path, or at the root of its own domain.

## 1. Install

```bash
sudo mkdir -p /opt/qsl-terminal && sudo chown "$USER" /opt/qsl-terminal
git clone https://github.com/mdiprima1/qsl-terminal.git /opt/qsl-terminal
cd /opt/qsl-terminal
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env && chmod 600 .env    # put your EODHD key in .env
```

## 2. Run it as a service

[deploy/qsl-terminal.service](../deploy/qsl-terminal.service) is a systemd unit. It starts the terminal on 127.0.0.1:8210, restarts it if it stops, and keeps saved research ideas in `/opt/qsl-terminal/data`.

```bash
sudo cp deploy/qsl-terminal.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now qsl-terminal
curl -s http://127.0.0.1:8210/api/health      # {"ok":true,"key_loaded":true,...}
```

Edit `User=` in the unit if the service should not run as `ubuntu`.

## 3. Put nginx and a login in front

[deploy/nginx-terminal.conf](../deploy/nginx-terminal.conf) holds two location blocks to include in your site's `server { }` block. The first serves the terminal; the second carries the live price stream, which needs buffering switched off and a long read timeout.

Create the login file once (the `htpasswd` tool is in the `apache2-utils` package):

```bash
sudo htpasswd -c /etc/nginx/qsl-terminal-users yourname
sudo cp deploy/nginx-terminal.conf /etc/nginx/snippets/qsl-terminal.conf
# add this line inside your site's server { } block:  include snippets/qsl-terminal.conf;
sudo nginx -t && sudo systemctl reload nginx
```

nginx passes the login name to the terminal in the `X-Remote-User` header. The terminal records it with each idea and keeps workspaces and the watchlist per name. The terminal trusts that header only when its built-in login is off, so do not expose the terminal's own port to the internet without a login.

Serve the site over HTTPS, for example with Let's Encrypt, so the login is not sent in clear text.

## 4. Update

```bash
cd /opt/qsl-terminal && git pull && .venv/bin/pip install -r requirements.txt && sudo systemctl restart qsl-terminal
```

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `EODHD_API_KEY` | none | The key. Takes precedence over the key file |
| `TERMINAL_KEY_FILE` | `.env` | A file with a line `EODHD_API_KEY=...` |
| `TERMINAL_DATA_DIR` | `data` | Folder for the terminal's database (`terminal.db`, SQLite): ideas, workspaces, watchlists, call counts |
| `TERMINAL_USERS` | none | Built-in login, `name:password` pairs separated by commas. Leave unset behind nginx's own login |
| `TERMINAL_PASSWORD` | none | Built-in login with one shared password; the user name is `terminal` |
| `TERMINAL_DAILY_CALL_LIMIT` | none | Cap on estimated EODHD calls per UTC day |
| `TERMINAL_PLUGINS` | none | Python modules that add routes and commands; see [plugins.md](plugins.md) |

## API calls

The server caches every answer for a time that suits the data: 15 seconds for live quotes, 15 minutes for daily prices, 6 hours for fundamentals. The top bar shows the calls used today against your plan's daily limit.
