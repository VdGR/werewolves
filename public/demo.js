const grid = document.querySelector("#demo-grid");
const phaseLabel = document.querySelector("#demo-phase");
const cycleLabel = document.querySelector("#demo-cycle");
const pauseButton = document.querySelector("#demo-pause");
const speedInput = document.querySelector("#demo-speed");
const errorBox = document.querySelector("#demo-error");

const namePool = [
  "Alex", "Amélie", "Bram", "Camille", "Daan", "Elise", "Fatima", "Gilles",
  "Hanne", "Idris", "Jana", "Kobe", "Lina", "Mats", "Nora", "Omar",
  "Pieter", "Rania", "Sam", "Tess", "Yara", "Zeno",
];

let hostKey = null;
let players = [];
let paused = false;
let cycle = 1;
let generation = 0;
let stepTimer = null;

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

async function jsonRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Demo request failed.");
  return data;
}

function hostRequest(path, options = {}) {
  const separator = path.includes("?") ? "&" : "?";
  return jsonRequest(`${path}${separator}key=${encodeURIComponent(hostKey)}`, options);
}

function addScreen(title, subtitle, src, kind) {
  const panel = document.createElement("section");
  panel.className = `demo-screen demo-${kind}`;
  const heading = document.createElement("header");
  const name = document.createElement("strong");
  name.textContent = title;
  const detail = document.createElement("span");
  detail.textContent = subtitle;
  heading.append(name, detail);
  const frame = document.createElement("iframe");
  frame.src = src;
  frame.title = `${title}: ${subtitle}`;
  panel.append(heading, frame);
  grid.append(panel);
}

function renderScreens() {
  grid.replaceChildren();
  addScreen("Dorpsscherm", "gedeeld display", "/display", "display");
  addScreen("Spelleider", "host controller", `/host?key=${encodeURIComponent(hostKey)}`, "host");
  players.forEach((player, index) => {
    addScreen(
      `Speler ${index + 1}`,
      player.name,
      `/?demoToken=${encodeURIComponent(player.token)}&demoSlot=${index + 1}`,
      "player"
    );
  });
}

async function createRandomGame() {
  const thisGeneration = ++generation;
  clearTimeout(stepTimer);
  phaseLabel.textContent = "Nieuw dorp maken…";
  await hostRequest("/api/host/reset", { method: "POST", body: "{}" });
  const names = shuffle(namePool).slice(0, 4);
  players = await Promise.all(names.map(async (name) => {
    const joined = await jsonRequest("/api/join", {
      method: "POST",
      body: JSON.stringify({ name, demo: true }),
    });
    return { name, token: joined.token };
  }));
  if (thisGeneration !== generation) return;
  await hostRequest("/api/host/start", { method: "POST", body: "{}" });
  renderScreens();
  cycleLabel.textContent = `Spel ${cycle}`;
  phaseLabel.textContent = "Schermen laden · eerste nacht start zo";
  scheduleStep(2200);
}

async function submitRandomActions() {
  const states = await Promise.all(players.map((player) =>
    jsonRequest(`/api/state?token=${encodeURIComponent(player.token)}`).catch(() => null)
  ));
  await Promise.all(states.map((state, index) => {
    if (!state?.targets?.length) return null;
    const target = state.targets[Math.floor(Math.random() * state.targets.length)];
    return jsonRequest(`/api/action?token=${encodeURIComponent(players[index].token)}`, {
      method: "POST",
      body: JSON.stringify({ targetId: target.id }),
    });
  }));
}

function delayForPhase(phase) {
  const base = phase === "day_discussion" ? 7000 : phase === "ended" ? 5500 : 3600;
  return Math.max(350, base / Number(speedInput.value));
}

function scheduleStep(delay) {
  clearTimeout(stepTimer);
  stepTimer = setTimeout(runStep, delay);
}

async function runStep() {
  if (paused) return scheduleStep(400);
  try {
    const state = await hostRequest("/api/host/state");
    const alive = state.players.filter((player) => player.alive).length;
    phaseLabel.textContent = `${state.phaseLabel} · ${alive} levend`;
    if (state.phase === "ended") {
      cycle += 1;
      stepTimer = setTimeout(() => createRandomGame().catch(showError), delayForPhase(state.phase));
      return;
    }
    if (["night_wolves", "night_seer", "day_vote"].includes(state.phase)) {
      phaseLabel.textContent = `${state.phaseLabel} · random geldige acties kiezen…`;
      await submitRandomActions();
    }
    const delay = delayForPhase(state.phase);
    phaseLabel.textContent = `${state.phaseLabel} · volgende fase over ${(delay / 1000).toFixed(1)} s`;
    stepTimer = setTimeout(async () => {
      if (paused) return runStep();
      try {
        await hostRequest("/api/host/advance", { method: "POST", body: "{}" });
        runStep();
      } catch (error) {
        showError(error);
      }
    }, delay);
  } catch (error) {
    showError(error);
  }
}

function showError(error) {
  errorBox.textContent = error.message || String(error);
  errorBox.classList.remove("hidden");
}

pauseButton.addEventListener("click", () => {
  paused = !paused;
  pauseButton.textContent = paused ? "Ga verder" : "Pauzeer";
  if (!paused) runStep();
});

document.querySelector("#demo-restart").addEventListener("click", () => {
  cycle += 1;
  createRandomGame().catch(showError);
});

jsonRequest("/api/demo/config")
  .then((config) => {
    hostKey = config.hostKey;
    return createRandomGame();
  })
  .catch(showError);
