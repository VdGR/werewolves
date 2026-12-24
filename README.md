# LAN Werewolves

A small-dependency Werewolves party game for a local network. Players use their phones for private roles, night actions, and votes. The host controls the game from a phone. A laptop runs the server, shows the shared village display, and plays audio cues.

## Requirements

- Node.js 20.9 or newer
- A laptop and phones connected to the same Wi-Fi or LAN

## Run the game

```bash
npm start
```

The terminal prints three kinds of links:

- Open the **laptop display** link on the laptop.
- Open the **host controller** link on the host's phone. It contains a temporary host key.
- Share the **player link** with everyone on the same network.

Keep the terminal open for the duration of the game. On the laptop display, click **Geluid aanzetten** once; browsers require a user gesture before playing audio.

### Run with Python instead of Node.js

The standalone Python server uses the same browser interface and game flow, without Node.js, TensorFlow, or the face-detection model. Portraits use a simple centered crop. Python 3.10 or newer is recommended.

Linux/macOS:

```bash
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install -r requirements-python.txt
python3 python_server.py
```

Windows PowerShell:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
py -3 -m pip install -r requirements-python.txt
py -3 python_server.py
```

If PowerShell blocks activation, the virtual environment can be used directly:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-python.txt
.\.venv\Scripts\python.exe python_server.py
```

For a different port or a stable host key:

```bash
PORT=8080 HOST_KEY=MYSECRET python3 python_server.py
```

Windows PowerShell equivalent:

```powershell
$env:PORT="8080"
$env:HOST_KEY="MYSECRET"
py -3 python_server.py
```

The server binds to all interfaces. Open the printed player URL from devices on the same LAN and allow the selected TCP port through the computer's firewall. `PUBLIC_URL=http://LAN-IP:PORT` can override the address encoded in the QR links.

On Windows, an Administrator PowerShell can allow the default port with:

```powershell
New-NetFirewallRule -DisplayName "LAN Werewolves Python" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
```

The QR dependency is optional: without it, the application still runs and shows the join URL in place of a QR code. Pillow is also optional; without it, player portraits are ignored.

In the Python version, all automatically supported night roles act in parallel. The host sees a live completion checklist and cannot end the night until every required action is submitted. Secret targets are not shown on the host screen. The host-controller QR remains visible on the shared display without a reveal button or timeout. Roles marked **host-begeleid** still require the host to resolve their special tabletop effects manually.

Run the Python game regression tests with:

```bash
python3 -m unittest discover -s test -p "test_python_server.py" -v
```

## Run with Docker on a local LAN

On a Linux laptop with Docker Engine and Docker Compose, build and start the game with:

```bash
docker compose up --build -d
docker compose logs -f werewolves
```

Docker publishes container port `3000` on the machine running Docker. Read the private display URL from the logs, replacing `localhost` with that machine's LAN hostname or IP when Docker is remote or virtualized. The QR codes use the same address that opened the display. Allow inbound TCP port `3000` through the machine's firewall if other devices cannot connect.

To choose another port or keep a stable host key:

```bash
PORT=8080 HOST_KEY=MYSECRET docker compose up --build -d
```

When Docker runs inside a separate NAT virtual machine (including VMware NAT/VMnet8), Docker publishes the port on the guest VM. To reach it through the Windows host, either switch the VM adapter to **Bridged** mode or configure VMware to forward the Windows host port to the guest port. If a proxy or port forward changes the public address, provide that address at runtime:

```bash
PUBLIC_URL=http://YOUR-LAN-HOSTNAME:3000 docker compose up --build -d
```

`PUBLIC_URL` is runtime configuration, not an address embedded in the image. It may use a LAN DNS/mDNS hostname instead of a fixed IP. The URL must point to the host and port that forwards to the VM's game port.

Stop the game with:

```bash
docker compose down
```

Game state is kept in memory and is lost when the container is replaced or restarted.

During the lobby, the laptop display renders local SVG QR codes for both the player link and the private host controller. The host QR is hidden by default and automatically disappears 20 seconds after being revealed. QR generation does not use an internet service. Links intentionally use plain HTTP because local HTTPS without a trusted certificate causes certificate failures on phones; the game sends no traffic outside the LAN.

Players reconnect automatically after ordinary Wi-Fi loss or a page refresh. Each player also receives a six-digit recovery code that can restore the same player session on another phone by entering the original name and code.

Players may optionally take or choose a portrait while joining. The phone only reduces it for LAN transport; the game laptop detects the largest face, crops around the head and shoulders, and creates a small 256×256 JPEG avatar. If no face is detected, it safely falls back to a centered crop. The transported photo and final avatar remain only in the laptop server's memory and disappear when the game resets or the server stops. The shared display uses these portraits on animated village characters that sleep at night, discuss during the day, vote, and receive personalized death or banishment sequences. This is face detection for framing only, never face recognition or identity matching.

The official BlazeFace model is downloaded once during `npm install`, verified against pinned SHA-256 hashes, and then loaded only from disk. Gameplay and face cropping therefore keep working without internet access.

## Automated evaluation demo

Run the accelerated demo with:

```bash
npm run demo
```

It opens one browser page with the shared village display filling the entire left half. The right half contains the host controller and four independent player phones. The demo creates four random names, lets the server randomly assign a balanced role set, submits valid random actions, advances every phase, and automatically starts a new game after a winner. A live status pill shows the current phase and time until the next transition. Use the toolbar to pause, change the speed, or reroll immediately. Demo control endpoints are enabled only by this command and only accept requests from the laptop itself.

The server ranks physical Wi-Fi and Ethernet interfaces and prints the most likely LAN address as the recommended link. Docker and other virtual interfaces are hidden by default. For network troubleshooting, include every detected interface with:

```bash
SHOW_ALL_ADDRESSES=1 npm start
```

## Role catalogue

The host can assign all 48 clearly defined playable roles from the requested Werewolf the Game Wiki list. The Moderator is represented by the host controller, duplicate entries for Priest and Poisoner are included only once, and entries for which the source provides no usable rules are omitted.

The lobby automatically creates a balanced base setup whenever the player count changes. Roughly one quarter of the players become Werewolves, one Village player becomes the Seer, and the remaining players become Villagers. Roles are shuffled and assigned by the server, so the host never chooses which player receives which role. The host can override the suggested role counts before starting.

An optional two-role mode deals two compatible roles to every player. The server refuses cross-team pairs, two conflicting neutral objectives, and known overpowered combinations such as two investigation roles, two protection roles, or two death-revenge roles. Additional roles such as Sheriff and Ghost can be layered onto either main team.

Assignment uses randomized backtracking: an unlucky first pairing is automatically rerolled. The game is rejected only when no complete compatible pairing exists for the selected pool.

Roles are labelled in the host controller as either:

- **Automatic**: the server currently resolves the complete role flow.
- **Host-assisted**: the role is assignable and its private rules are shown on the player's phone, but the host resolves its special effect.

The automatic MVP flow currently includes:

- Werewolves jointly choose a victim at night.
- The Seer inspects one living player each night.
- Villagers discuss and vote during the day.

A tied werewolf vote causes no night victim. A tied village vote causes no banishment. The village wins when every werewolf is eliminated. The werewolves win when their number is at least equal to all remaining villagers.

The linked community page is incomplete and contradictory for several entries. Roles whose page provides no rules are intentionally marked host-assisted instead of silently inventing a rule variant.

## Configuration

The server listens on port `3000`. To use another port or a fixed host key:

```bash
PORT=8080 HOST_KEY=MYSECRET npm start
```

Game state is kept in memory and resets when the server restarts.
