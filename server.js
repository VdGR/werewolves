const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const QRCode = require("qrcode");
const { roles, getRole, publicRole, areRolesCompatible } = require("./roles");
const { getNetworkCandidates } = require("./network");
const { processAvatarDataUrl } = require("./avatar-processor");

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const HOST_KEY = process.env.HOST_KEY || crypto.randomBytes(3).toString("hex").toUpperCase();
const DEMO_MODE = process.env.DEMO_MODE === "1";
const CONTAINERIZED = process.env.CONTAINERIZED === "1";
const PUBLIC_URL = normalizePublicUrl(process.env.PUBLIC_URL);

function normalizePublicUrl(value) {
  if (!value) return null;
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("PUBLIC_URL must be an HTTP(S) URL without credentials.");
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error("PUBLIC_URL must contain only the scheme, host, and optional port.");
  }
  return url.origin;
}

const clients = new Set();

function createGame() {
  return {
    phase: "lobby",
    round: 0,
    players: [],
    actions: new Map(),
    pendingNightVictimId: null,
    lastEvent: null,
    winner: null,
    dualRoleMode: false,
    revision: 0,
  };
}

let game = createGame();

const phaseLabels = {
  lobby: "Lobby",
  night_wolves: "De weerwolven worden wakker",
  night_seer: "De ziener wordt wakker",
  dawn: "Het dorp wordt wakker",
  day_discussion: "Bespreking in het dorp",
  day_vote: "Het dorp stemt",
  day_result: "Uitslag van de stemming",
  ended: "Het spel is afgelopen",
};

function randomId(bytes = 12) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function uniqueResumeCode() {
  let code;
  do {
    code = String(crypto.randomInt(100_000, 1_000_000));
  } while (game.players.some((player) => player.resumeCode === code));
  return code;
}

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.randomInt(index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function getPlayerByToken(token) {
  return game.players.find((player) => player.token === token);
}

function getPlayerById(id) {
  return game.players.find((player) => player.id === id);
}

function playerRoleIds(player) {
  return [player.role, player.secondaryRole].filter(Boolean);
}

function playerRoleDefinitions(player) {
  return playerRoleIds(player).map(getRole).filter(Boolean);
}

function playerHasRole(player, roleId) {
  return playerRoleIds(player).includes(roleId);
}

function playerHasProperty(player, property) {
  return playerRoleDefinitions(player).some((definition) => definition[property]);
}

function alivePlayers() {
  return game.players.filter((player) => player.alive);
}

function countSubmittedActions() {
  if (game.phase === "night_wolves") {
    const eligible = alivePlayers().filter((player) => playerHasProperty(player, "packVoter"));
    return { submitted: eligible.filter((player) => game.actions.has(player.id)).length, total: eligible.length };
  }

  if (game.phase === "night_seer") {
    const eligible = alivePlayers().filter((player) => playerHasRole(player, "seer"));
    return { submitted: eligible.filter((player) => game.actions.has(player.id)).length, total: eligible.length };
  }

  if (game.phase === "day_vote") {
    const eligible = alivePlayers();
    return { submitted: eligible.filter((player) => game.actions.has(player.id)).length, total: eligible.length };
  }

  return { submitted: 0, total: 0 };
}

function publicPlayers() {
  return game.players.map(({ id, name, alive, connected, avatarVersion }) => ({
    id,
    name,
    alive,
    connected,
    avatarVersion: avatarVersion || null,
  }));
}

function availableTargets(player) {
  if (!player.alive) return [];

  if (game.phase === "night_wolves" && playerHasProperty(player, "packVoter")) {
    return alivePlayers()
      .filter((target) => !playerHasProperty(target, "isWolf"))
      .map(({ id, name }) => ({ id, name }));
  }

  if (game.phase === "night_seer" && playerHasRole(player, "seer")) {
    return alivePlayers()
      .filter((target) => target.id !== player.id)
      .map(({ id, name }) => ({ id, name }));
  }

  if (game.phase === "day_vote") {
    return alivePlayers()
      .filter((target) => target.id !== player.id)
      .map(({ id, name }) => ({ id, name }));
  }

  return [];
}

function playerInstruction(player) {
  if (!player.alive) return "Je bent uitgeschakeld. Volg het spel stil mee.";

  switch (game.phase) {
    case "lobby":
      return "Wacht tot de spelleider het spel start.";
    case "night_wolves":
      return playerHasProperty(player, "packVoter")
        ? "Kies in stilte wie de weerwolven aanvallen."
        : "Sluit je ogen en wacht rustig af.";
    case "night_seer":
      return playerHasRole(player, "seer")
        ? "Kies één speler van wie je de rol wilt zien."
        : "Sluit je ogen en wacht rustig af.";
    case "dawn":
      return "Het dorp wordt wakker. Kijk naar het hostscherm.";
    case "day_discussion":
      return "Bespreek wie volgens jou een weerwolf is.";
    case "day_vote":
      return "Stem op de speler die het dorp wil verbannen.";
    case "day_result":
      return "Bekijk de uitslag op het hostscherm.";
    case "ended":
      return "Het spel is afgelopen.";
    default:
      return "Wacht op de spelleider.";
  }
}

function playerState(player) {
  const ownAction = game.actions.get(player.id);
  let vision = null;

  if (game.phase === "night_seer" && playerHasRole(player, "seer") && ownAction) {
    const target = getPlayerById(ownAction);
    if (target) {
      const targetRoles = playerRoleDefinitions(target);
      vision = {
        name: target.name,
        isWerewolf: targetRoles.some((role) => role.team === "werewolf" || role.appearsEvil),
      };
    }
  }

  const knowsWolfPack = playerHasProperty(player, "isWolf");
  const isMason = playerHasRole(player, "mason");
  const teammates = knowsWolfPack
    ? game.players
        .filter((other) => playerHasProperty(other, "isWolf") && other.id !== player.id)
        .map(({ name, alive }) => ({ name, alive }))
    : isMason
      ? game.players
          .filter((other) => playerHasRole(other, "mason") && other.id !== player.id)
          .map(({ name, alive }) => ({ name, alive }))
      : [];

  return {
    revision: game.revision,
    phase: game.phase,
    phaseLabel: phaseLabels[game.phase],
    round: game.round,
    players: publicPlayers(),
    self: {
      id: player.id,
      name: player.name,
      alive: player.alive,
      role: game.phase === "lobby" ? null : player.role,
      roleInfo: game.phase === "lobby" ? [] : playerRoleDefinitions(player).map(publicRole),
      resumeCode: player.resumeCode,
      teammates,
      teammateLabel: knowsWolfPack ? "Andere weerwolven" : isMason ? "Andere vrijmetselaars" : null,
    },
    instruction: playerInstruction(player),
    targets: availableTargets(player),
    selectedTargetId: ownAction || null,
    vision,
    event: game.lastEvent,
    winner: game.winner,
  };
}

function hostState() {
  return {
    revision: game.revision,
    phase: game.phase,
    phaseLabel: phaseLabels[game.phase],
    round: game.round,
    players: game.players.map((player) => ({
      id: player.id,
      name: player.name,
      alive: player.alive,
      connected: player.connected,
      avatarVersion: player.avatarVersion || null,
      roles: game.phase === "lobby" ? [] : playerRoleDefinitions(player).map(publicRole),
    })),
    actionProgress: countSubmittedActions(),
    event: game.lastEvent,
    winner: game.winner,
    dualRoleMode: game.dualRoleMode,
  };
}

function displayState() {
  return {
    revision: game.revision,
    phase: game.phase,
    phaseLabel: phaseLabels[game.phase],
    round: game.round,
    players: publicPlayers(),
    event: game.lastEvent,
    winner: game.winner,
  };
}

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(data));
}

function broadcast() {
  game.revision += 1;

  for (const client of clients) {
    const data = client.isHost ? hostState() : client.isDisplay ? displayState() : playerState(client.player);
    client.response.write(`event: state\ndata: ${JSON.stringify(data)}\n\n`);
  }
}

function setPhase(phase, event = null) {
  game.phase = phase;
  game.actions.clear();
  game.lastEvent = event;
  broadcast();
}

function tallyVotes(voterFilter = () => true) {
  const counts = new Map();
  for (const [voterId, targetId] of game.actions) {
    const voter = getPlayerById(voterId);
    if (!voter || !voter.alive || !voterFilter(voter)) continue;
    counts.set(targetId, (counts.get(targetId) || 0) + 1);
  }

  if (counts.size === 0) return { targetId: null, tied: false };

  const highestCount = Math.max(...counts.values());
  const leaders = [...counts.entries()].filter(([, count]) => count === highestCount);
  return { targetId: leaders.length === 1 ? leaders[0][0] : null, tied: leaders.length > 1 };
}

function determineWinner() {
  const wolves = alivePlayers().filter((player) =>
    playerRoleDefinitions(player).some((role) => role.isWolf && role.team === "werewolf")
  ).length;
  const villagers = alivePlayers().length - wolves;

  if (wolves === 0) return "village";
  if (wolves >= villagers) return "werewolves";
  return null;
}

function finishIfNeeded() {
  const winner = determineWinner();
  if (!winner) return false;

  game.winner = winner;
  setPhase("ended", {
    type: "victory",
    message: winner === "village" ? "Het dorp wint!" : "De weerwolven winnen!",
  });
  return true;
}

function resolveNightAttack() {
  const result = tallyVotes((player) => playerHasProperty(player, "packVoter"));
  game.pendingNightVictimId = result.tied ? null : result.targetId;
}

function revealDawn() {
  const victim = getPlayerById(game.pendingNightVictimId);
  game.pendingNightVictimId = null;

  if (victim && victim.alive) {
    victim.alive = false;
    setPhase("dawn", {
      type: "death",
      playerId: victim.id,
      message: `${victim.name} heeft de nacht niet overleefd.`,
    });
  } else {
    setPhase("dawn", {
      type: "safe_night",
      message: "Iedereen heeft de nacht overleefd.",
    });
  }

  if (!finishIfNeeded()) broadcast();
}

function resolveDayVote() {
  const result = tallyVotes();
  const victim = getPlayerById(result.targetId);

  if (victim && victim.alive) {
    victim.alive = false;
    setPhase("day_result", {
      type: "banishment",
      playerId: victim.id,
      role: victim.role,
      message: `${victim.name} is door het dorp verbannen.`,
    });
  } else {
    setPhase("day_result", {
      type: "tie",
      message: result.tied ? "De stemming eindigt gelijk. Niemand wordt verbannen." : "Er zijn geen geldige stemmen. Niemand wordt verbannen.",
    });
  }

  if (!finishIfNeeded()) broadcast();
}

function advanceGame() {
  switch (game.phase) {
    case "night_wolves":
      resolveNightAttack();
      setPhase("night_seer");
      break;
    case "night_seer":
      revealDawn();
      break;
    case "dawn":
      setPhase("day_discussion");
      break;
    case "day_discussion":
      setPhase("day_vote");
      break;
    case "day_vote":
      resolveDayVote();
      break;
    case "day_result":
      game.round += 1;
      setPhase("night_wolves");
      break;
    default:
      throw new Error("This phase cannot be advanced.");
  }
}

function defaultRoleIds(playerCount, werewolfCount) {
  const maxWerewolves = Math.max(1, Math.floor((playerCount - 1) / 2));
  const recommendedWerewolves = Math.max(1, Math.round(playerCount / 4));
  const requestedWerewolves = Number(werewolfCount) || recommendedWerewolves;
  const wolfCount = Math.min(Math.max(1, requestedWerewolves), maxWerewolves);
  return [
    ...Array(wolfCount).fill("werewolf"),
    "seer",
    ...Array(playerCount - wolfCount - 1).fill("villager"),
  ];
}

function selectedRoleIds(roleCounts, includeAdditional) {
  if (!roleCounts || typeof roleCounts !== "object") return [];
  return roles.flatMap((definition) => {
    if (definition.team === "additional" && !includeAdditional) return [];
    const count = Math.max(0, Math.min(20, Number(roleCounts[definition.id]) || 0));
    return Array(count).fill(definition.id);
  });
}

function pairRoles(roleIds) {
  const cards = shuffle(roleIds);

  function search(remaining, pairs) {
    if (remaining.length === 0) return pairs;
    const [first, ...rest] = remaining;
    const candidateIndexes = shuffle(rest.map((_, index) => index));
    for (const index of candidateIndexes) {
      const second = rest[index];
      if (!areRolesCompatible(first, second)) continue;
      const next = rest.filter((_, restIndex) => restIndex !== index);
      const result = search(next, [...pairs, [first, second]]);
      if (result) return result;
    }
    return null;
  }

  const pairs = search(cards, []);
  if (!pairs) {
    throw new Error("No complete compatible assignment exists for this role pool. Random retries were already exhausted; adjust at least one selected role.");
  }
  return pairs.map((pair) => pair.sort((first, second) => {
    return Number(getRole(first).team === "additional") - Number(getRole(second).team === "additional");
  }));
}

function startGame(werewolfCount, roleCounts, dualRoleMode = false) {
  const playerCount = game.players.length;
  if (playerCount < 4) throw new Error("At least 4 players are required.");

  const chosenRoleIds = selectedRoleIds(roleCounts, dualRoleMode);
  const expectedRoleCount = playerCount * (dualRoleMode ? 2 : 1);
  const fallbackRoleIds = defaultRoleIds(playerCount, werewolfCount);
  const selectedIds = chosenRoleIds.length ? chosenRoleIds : fallbackRoleIds;
  if (selectedIds.length !== expectedRoleCount) {
    throw new Error(`Choose exactly ${expectedRoleCount} roles; currently ${selectedIds.length} are selected.`);
  }
  if (!selectedIds.some((id) => getRole(id)?.isWolf && getRole(id)?.team === "werewolf")) {
    throw new Error("Choose at least one Werewolf role that belongs to the Werewolf team.");
  }

  const assignments = dualRoleMode ? shuffle(pairRoles(selectedIds)) : shuffle(selectedIds.map((id) => [id]));

  game.players.forEach((player, index) => {
    player.role = assignments[index][0];
    player.secondaryRole = assignments[index][1] || null;
    player.alive = true;
  });
  game.dualRoleMode = dualRoleMode;
  game.round = 1;
  game.winner = null;
  game.pendingNightVictimId = null;
  setPhase("night_wolves");
}

async function readJson(request, maxBytes = 16_384) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > maxBytes) throw new Error("Request body is too large.");
  }
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("Invalid JSON body.");
  }
}

function serveFile(response, fileName) {
  const extensions = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
  };
  const filePath = path.join(PUBLIC_DIR, fileName);
  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendJson(response, 404, { error: "Not found." });
      return;
    }
    response.writeHead(200, {
      "Content-Type": extensions[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    response.end(content);
  });
}

function requireHost(url) {
  if (url.searchParams.get("key") !== HOST_KEY) throw new Error("Invalid host key.");
}

function requirePlayer(url) {
  const player = getPlayerByToken(url.searchParams.get("token"));
  if (!player) throw new Error("Player session not found.");
  return player;
}

function isLoopbackRequest(request) {
  return ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress);
}

async function displayConfig(request) {
  const requestUrl = new URL(request.url, `http://${request.headers.host || `localhost:${PORT}`}`);
  const [recommended] = PUBLIC_URL || CONTAINERIZED ? [] : getNetworkCandidates();
  const playerUrl = PUBLIC_URL || (recommended
    ? `http://${recommended.address}:${PORT}`
    : requestUrl.origin);
  const hostUrl = `${playerUrl}/host?key=${HOST_KEY}`;
  const qrOptions = {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 2,
    color: { dark: "#17131d", light: "#fffaf0" },
  };
  const [playerQr, hostQr] = await Promise.all([
    QRCode.toString(playerUrl, qrOptions),
    QRCode.toString(hostUrl, qrOptions),
  ]);

  return {
    interfaceName: recommended?.interfaceName || (PUBLIC_URL ? "PUBLIC_URL" : "request"),
    kind: recommended?.kind || "configured",
    playerUrl,
    hostUrl,
    playerQr,
    hostQr,
  };
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);

  try {
    if (request.method === "GET" && url.pathname === "/") return serveFile(response, "player.html");
    if (request.method === "GET" && url.pathname === "/host") return serveFile(response, "host.html");
    if (request.method === "GET" && url.pathname === "/display") return serveFile(response, "display.html");
    if (request.method === "GET" && url.pathname === "/demo" && DEMO_MODE) return serveFile(response, "demo.html");
    if (request.method === "GET" && url.pathname === "/styles.css") return serveFile(response, "styles.css");
    if (request.method === "GET" && url.pathname === "/player.js") return serveFile(response, "player.js");
    if (request.method === "GET" && url.pathname === "/host.js") return serveFile(response, "host.js");
    if (request.method === "GET" && url.pathname === "/display.js") return serveFile(response, "display.js");
    if (request.method === "GET" && url.pathname === "/demo.js" && DEMO_MODE) return serveFile(response, "demo.js");

    if (request.method === "GET" && url.pathname === "/api/health") {
      return sendJson(response, 200, { ok: true, demoMode: DEMO_MODE });
    }

    if (request.method === "GET" && url.pathname === "/api/demo/config" && DEMO_MODE) {
      if (!isLoopbackRequest(request)) return sendJson(response, 403, { error: "Demo control is available only on this laptop." });
      return sendJson(response, 200, { hostKey: HOST_KEY });
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/avatar/")) {
      const playerId = decodeURIComponent(url.pathname.slice("/api/avatar/".length));
      const player = getPlayerById(playerId);
      if (!player?.avatar) return sendJson(response, 404, { error: "Avatar not found." });
      response.writeHead(200, {
        "Content-Type": player.avatar.mimeType,
        "Content-Length": player.avatar.data.length,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(player.avatar.data);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/join") {
      if (game.phase !== "lobby") return sendJson(response, 409, { error: "Het spel is al gestart." });
      const { name, avatarDataUrl, demo } = await readJson(request, 2_750_000);
      const cleanName = String(name || "").trim().slice(0, 24);
      if (!cleanName) return sendJson(response, 400, { error: "Vul een naam in." });
      if (game.players.some((player) => player.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase())) {
        return sendJson(response, 409, { error: "Die naam is al in gebruik." });
      }

      const avatar = await processAvatarDataUrl(avatarDataUrl);
      const player = {
        id: randomId(6),
        token: randomId(),
        resumeCode: uniqueResumeCode(),
        name: cleanName,
        role: null,
        secondaryRole: null,
        alive: true,
        connected: Boolean(DEMO_MODE && demo && isLoopbackRequest(request)),
        avatar,
        avatarVersion: avatar ? randomId(4) : null,
      };
      game.players.push(player);
      sendJson(response, 201, {
        token: player.token,
        resumeCode: player.resumeCode,
        avatarCropMode: avatar?.cropMode || null,
        state: playerState(player),
      });
      broadcast();
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/resume") {
      const { name, resumeCode } = await readJson(request);
      const cleanName = String(name || "").trim();
      const cleanCode = String(resumeCode || "").replace(/\D/g, "");
      const player = game.players.find((candidate) =>
        candidate.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase() && candidate.resumeCode === cleanCode
      );
      if (!player) return sendJson(response, 404, { error: "Naam of herstelcode klopt niet." });
      return sendJson(response, 200, {
        token: player.token,
        resumeCode: player.resumeCode,
        state: playerState(player),
      });
    }

    if (request.method === "GET" && url.pathname === "/api/state") {
      const player = requirePlayer(url);
      return sendJson(response, 200, playerState(player));
    }

    if (request.method === "GET" && url.pathname === "/api/roles") {
      return sendJson(response, 200, { roles: roles.map(publicRole) });
    }

    if (request.method === "GET" && url.pathname === "/api/display/config") {
      if (!isLoopbackRequest(request) && url.searchParams.get("key") !== HOST_KEY) {
        return sendJson(response, 403, { error: "The private display configuration is available only on the server laptop." });
      }
      return sendJson(response, 200, await displayConfig(request));
    }

    if (request.method === "GET" && url.pathname === "/api/events") {
      const isHost = url.searchParams.has("key");
      const isDisplay = url.searchParams.get("display") === "1";
      let player = null;
      if (isHost) requireHost(url);
      else if (!isDisplay) player = requirePlayer(url);

      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      response.write("retry: 1500\n\n");

      const client = { response, isHost, isDisplay, player };
      clients.add(client);
      if (player) player.connected = true;
      const initialState = isHost ? hostState() : isDisplay ? displayState() : playerState(player);
      response.write(`event: state\ndata: ${JSON.stringify(initialState)}\n\n`);
      broadcast();

      request.on("close", () => {
        clients.delete(client);
        if (player) {
          const stillConnected = [...clients].some((other) => other.player === player);
          player.connected = stillConnected;
          broadcast();
        }
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/action") {
      const player = requirePlayer(url);
      const { targetId } = await readJson(request);
      if (!player.alive) return sendJson(response, 403, { error: "Je bent uitgeschakeld." });
      if (!availableTargets(player).some((target) => target.id === targetId)) {
        return sendJson(response, 400, { error: "Dit is geen geldige keuze." });
      }
      game.actions.set(player.id, targetId);
      sendJson(response, 200, { ok: true });
      broadcast();
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/host/state") {
      requireHost(url);
      return sendJson(response, 200, hostState());
    }

    if (request.method === "POST" && url.pathname === "/api/host/start") {
      requireHost(url);
      if (game.phase !== "lobby") return sendJson(response, 409, { error: "Het spel is al gestart." });
      const { werewolfCount, roleCounts, dualRoleMode } = await readJson(request);
      startGame(werewolfCount, roleCounts, Boolean(dualRoleMode));
      return sendJson(response, 200, { ok: true });
    }

    if (request.method === "POST" && url.pathname === "/api/host/advance") {
      requireHost(url);
      advanceGame();
      return sendJson(response, 200, { ok: true });
    }

    if (request.method === "POST" && url.pathname === "/api/host/reset") {
      requireHost(url);
      game = createGame();
      broadcast();
      return sendJson(response, 200, { ok: true });
    }

    sendJson(response, 404, { error: "Not found." });
  } catch (error) {
    sendJson(response, 400, { error: error.message || "Unexpected error." });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  const candidates = getNetworkCandidates(undefined, process.env.SHOW_ALL_ADDRESSES === "1");
  const [recommended, ...alternatives] = candidates;

  console.log("LAN Werewolves is running.\n");
  console.log(`Laptop display:  http://localhost:${PORT}/display?key=${HOST_KEY}`);
  if (DEMO_MODE) console.log(`Evaluation demo: http://localhost:${PORT}/demo`);

  if (PUBLIC_URL) {
    console.log("\nConfigured public links:");
    console.log(`Players:         ${PUBLIC_URL}`);
    console.log(`Host controller: ${PUBLIC_URL}/host?key=${HOST_KEY}`);
  } else if (CONTAINERIZED) {
    console.log("\nOpen the laptop display using this computer's LAN hostname or IP.");
    console.log("The QR codes will use the same address that was used to open the display.");
  } else if (recommended) {
    console.log(`\nRecommended ${recommended.kind} links (${recommended.interfaceName}):`);
    console.log(`Players:         http://${recommended.address}:${PORT}`);
    console.log(`Host controller: http://${recommended.address}:${PORT}/host?key=${HOST_KEY}`);
  } else {
    console.log("\nNo physical LAN address was detected. Set PUBLIC_URL when running behind a VM or port forward.");
  }

  if (alternatives.length) {
    console.log("\nOther possible LAN addresses:");
    for (const candidate of alternatives) {
      console.log(`- ${candidate.kind} ${candidate.interfaceName}: http://${candidate.address}:${PORT}`);
    }
  }

  console.log("\nKeep this terminal open while playing.");
  console.log("Set SHOW_ALL_ADDRESSES=1 to include Docker, VPN, and other virtual interfaces.");
});
