let audioContext = null;
let previousState = null;
let displayConfig = null;
let hostQrTimeout = null;
let characterEventTimeout = null;
let lastCharacterEventKey = null;
let currentPhase = "lobby";

const connection = document.querySelector("#connection");

function setConnected(isConnected) {
  connection.textContent = isConnected ? "verbonden" : "offline";
  connection.classList.toggle("offline", !isConnected);
}

function phasePrompt(phase) {
  return {
    lobby: "Iedereen kan nu aansluiten via de spelerlink.",
    night_wolves: "Het dorp slaapt. Iedereen sluit de ogen.",
    night_seer: "Het dorp slaapt. Iedereen houdt de ogen gesloten.",
    dawn: "Het dorp wordt wakker.",
    day_discussion: "Wie gedraagt zich verdacht? Tijd om te overleggen.",
    day_vote: "Breng nu je stem uit op je gsm.",
    day_result: "De stemmen zijn geteld.",
    ended: "Het spel is afgelopen.",
  }[phase] || "";
}

function render(state) {
  currentPhase = state.phase;
  document.querySelector("#round").textContent = state.round ? `Ronde ${state.round}` : "Wachten op spelers";
  document.querySelector("#phase-title").textContent = state.phaseLabel;
  document.querySelector("#event-message").textContent = state.event?.message || phasePrompt(state.phase);
  document.querySelector("#join-panel").classList.toggle("hidden", state.phase !== "lobby" || !displayConfig);
  document.querySelector("#player-count").textContent = `${state.players.length} ${state.players.length === 1 ? "speler" : "spelers"}`;

  const sky = document.querySelector("#sky");
  sky.classList.toggle("night", state.phase.startsWith("night"));
  sky.classList.toggle("day", ["dawn", "day_discussion", "day_vote", "day_result"].includes(state.phase));

  const roster = document.querySelector("#roster");
  roster.replaceChildren(...state.players.map((player) => {
    const item = document.createElement("div");
    item.className = `display-player${player.alive ? "" : " dead"}`;
    const name = document.createElement("span");
    name.textContent = player.name;
    item.append(createAvatar(player, "avatar-roster"), name);
    return item;
  }));

  const villageScene = document.querySelector("#village-scene");
  villageScene.className = `village-scene phase-${state.phase}${state.phase === "lobby" ? " hidden" : ""}`;
  villageScene.replaceChildren(...state.players.map((player, index) => createVillageCharacter(player, index)));

  const winnerCard = document.querySelector("#winner-card");
  winnerCard.classList.toggle("hidden", !state.winner);
  if (state.winner) {
    winnerCard.textContent = state.winner === "village" ? "Het dorp wint!" : "De weerwolven winnen!";
  }

  maybeAnimateCharacterEvent(state);

  playStateSound(state);
  previousState = state;
}

function playerInitials(name) {
  return name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
}

function createAvatar(player, extraClass = "") {
  const avatar = document.createElement("span");
  avatar.className = `avatar ${extraClass}`.trim();
  const initials = document.createElement("span");
  initials.textContent = playerInitials(player.name);
  avatar.append(initials);
  if (player.avatarVersion) {
    const image = document.createElement("img");
    image.src = `/api/avatar/${encodeURIComponent(player.id)}?v=${encodeURIComponent(player.avatarVersion)}`;
    image.alt = "";
    image.addEventListener("error", () => image.remove());
    avatar.append(image);
  }
  return avatar;
}

function createVillageCharacter(player, index) {
  const character = document.createElement("div");
  character.className = `village-character${player.alive ? "" : " dead"}`;
  character.dataset.playerId = player.id;
  character.style.setProperty("--character-index", index);

  const figure = document.createElement("div");
  figure.className = "character-figure";
  figure.append(createAvatar(player, "character-head"));
  const body = document.createElement("span");
  body.className = "character-body";
  figure.append(body);

  const name = document.createElement("span");
  name.className = "character-name";
  name.textContent = player.name;
  character.append(figure, name);
  return character;
}

function maybeAnimateCharacterEvent(state) {
  if (!state.event?.playerId || !["death", "banishment"].includes(state.event.type)) return;
  const eventKey = `${state.event.type}:${state.event.playerId}:${state.event.message}`;
  if (eventKey === lastCharacterEventKey) return;
  const player = state.players.find((candidate) => candidate.id === state.event.playerId);
  if (!player) return;
  lastCharacterEventKey = eventKey;

  const overlay = document.querySelector("#character-event");
  overlay.className = `character-event ${state.event.type}`;
  const avatarTarget = document.querySelector("#event-avatar");
  const avatar = createAvatar(player, "event-avatar");
  avatarTarget.replaceChildren(...[...avatar.childNodes]);
  document.querySelector("#character-event-kicker").textContent = state.event.type === "death" ? "De nacht eist een slachtoffer" : "Het dorp heeft beslist";
  document.querySelector("#character-event-name").textContent = player.name;
  document.querySelector("#character-event-text").textContent = state.event.message;

  clearTimeout(characterEventTimeout);
  characterEventTimeout = setTimeout(() => overlay.classList.add("hidden"), 4_800);
}

function renderDisplayConfig(config) {
  displayConfig = config;
  document.querySelector("#player-qr").innerHTML = config.playerQr;
  document.querySelector("#host-qr").innerHTML = config.hostQr;
  document.querySelector("#player-url").textContent = config.playerUrl;
  document.querySelector("#host-url").textContent = config.hostUrl;
  document.querySelector("#network-help").textContent = `Via ${config.kind} (${config.interfaceName}). Werkt scannen niet? Controleer dat de gsm op hetzelfde wifi-netwerk zit en niet op een geïsoleerd gastnetwerk.`;
  document.querySelector("#network-help").classList.remove("hidden");
  document.querySelector("#join-panel").classList.toggle("hidden", currentPhase !== "lobby");
}

function hideHostQr() {
  document.querySelector("#host-qr-private").classList.add("hidden");
  document.querySelector("#host-qr-placeholder").classList.remove("hidden");
  clearTimeout(hostQrTimeout);
  hostQrTimeout = null;
}

function tone(frequency, start, duration, volume = 0.08, type = "sine") {
  if (!audioContext) return;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime + start);
  gain.gain.setValueAtTime(0.0001, audioContext.currentTime + start);
  gain.gain.exponentialRampToValueAtTime(volume, audioContext.currentTime + start + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + start + duration);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start(audioContext.currentTime + start);
  oscillator.stop(audioContext.currentTime + start + duration + 0.05);
}

function playStateSound(state) {
  if (!audioContext || !previousState || previousState.revision === state.revision) return;
  if (previousState.phase === state.phase && previousState.event?.message === state.event?.message) return;

  if (["death", "banishment"].includes(state.event?.type)) {
    tone(180, 0, 0.8, 0.12, "triangle");
    tone(120, 0.25, 1.1, 0.1, "triangle");
  } else if (state.event?.type === "victory") {
    tone(330, 0, 0.35);
    tone(440, 0.25, 0.35);
    tone(660, 0.5, 0.7);
  } else if (state.phase.startsWith("night")) {
    tone(220, 0, 0.7, 0.08, "triangle");
    tone(164, 0.2, 0.9, 0.07, "triangle");
  } else if (state.phase === "dawn") {
    tone(440, 0, 0.35);
    tone(554, 0.2, 0.45);
  } else {
    tone(440, 0, 0.22, 0.06);
  }
}

document.querySelector("#sound-button").addEventListener("click", async (event) => {
  audioContext ||= new AudioContext();
  await audioContext.resume();
  tone(440, 0, 0.2);
  event.currentTarget.textContent = "Geluid staat aan";
  event.currentTarget.disabled = true;
});

document.querySelector("#fullscreen-button").addEventListener("click", async () => {
  if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
  else await document.exitFullscreen();
});

document.querySelector("#show-host-qr").addEventListener("click", () => {
  document.querySelector("#host-qr-placeholder").classList.add("hidden");
  document.querySelector("#host-qr-private").classList.remove("hidden");
  clearTimeout(hostQrTimeout);
  hostQrTimeout = setTimeout(hideHostQr, 20_000);
});

const displayKey = new URLSearchParams(location.search).get("key");
const displayConfigUrl = displayKey
  ? `/api/display/config?key=${encodeURIComponent(displayKey)}`
  : "/api/display/config";

fetch(displayConfigUrl)
  .then((response) => response.json().then((data) => ({ response, data })))
  .then(({ response, data }) => {
    if (!response.ok) throw new Error(data.error);
    renderDisplayConfig(data);
  })
  .catch((error) => {
    document.querySelector("#network-help").textContent = error.message || "De LAN-links konden niet worden bepaald.";
    document.querySelector("#network-help").classList.remove("hidden");
  });

const source = new EventSource("/api/events?display=1");
source.addEventListener("open", () => setConnected(true));
source.addEventListener("error", () => setConnected(false));
source.addEventListener("state", (event) => render(JSON.parse(event.data)));
