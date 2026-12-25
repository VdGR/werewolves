const hostKey = new URLSearchParams(location.search).get("key");

const connection = document.querySelector("#connection");
const hostError = document.querySelector("#host-error");
const lobbyControls = document.querySelector("#lobby-controls");
const gameControls = document.querySelector("#game-controls");
const winnerCard = document.querySelector("#winner-card");
const selectedRoleCounts = {};
let availableRoles = [];
let latestPlayerCount = 0;
let previousPlayerCount = 0;
let automaticRoleSetup = true;

async function request(path, options = {}) {
  const separator = path.includes("?") ? "&" : "?";
  const response = await fetch(`${path}${separator}key=${encodeURIComponent(hostKey || "")}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Er ging iets mis.");
  return data;
}

function setConnected(isConnected) {
  connection.textContent = isConnected ? "verbonden" : "offline";
  connection.classList.toggle("offline", !isConnected);
}

function render(state) {
  previousPlayerCount = latestPlayerCount;
  latestPlayerCount = state.players.length;
  document.querySelector("#round").textContent = state.round ? `Ronde ${state.round}` : "Wachten op spelers";
  document.querySelector("#phase-title").textContent = state.phaseLabel;
  document.querySelector("#event-message").textContent = state.event?.message || phasePrompt(state.phase);
  document.querySelector("#player-count").textContent = `${state.players.length} ${state.players.length === 1 ? "speler" : "spelers"}`;

  lobbyControls.classList.toggle("hidden", state.phase !== "lobby");
  gameControls.classList.toggle("hidden", ["lobby", "ended"].includes(state.phase));

  const { submitted, total } = state.actionProgress;
  document.querySelector("#action-progress").textContent = total
    ? `${submitted} van ${total} acties ontvangen`
    : "Geen acties nodig in deze fase";

  const advanceButton = document.querySelector("#advance-button");
  advanceButton.textContent = advanceLabel(state.phase);

  winnerCard.classList.toggle("hidden", !state.winner);
  if (state.winner) {
    winnerCard.textContent = state.winner === "village" ? "Het dorp wint!" : "De weerwolven winnen!";
  }

  const roster = document.querySelector("#roster");
  roster.replaceChildren(...state.players.map((player) => {
    const row = document.createElement("div");
    row.className = `roster-player${player.alive ? "" : " dead"}`;

    const dot = document.createElement("span");
    dot.className = `status-dot${player.connected ? " online" : ""}`;
    const avatar = createAvatar(player);
    const name = document.createElement("span");
    name.textContent = player.name;
    const role = document.createElement("span");
    role.className = "role-tag";
    role.textContent = player.roles.map((definition) => definition.name).join(" + ");
    row.append(dot, avatar, name, role);
    return row;
  }));

  if (state.phase === "lobby" && automaticRoleSetup && previousPlayerCount !== latestPlayerCount && availableRoles.length) {
    populateAutomaticRoles();
  }

}

function createAvatar(player) {
  const avatar = document.createElement("span");
  avatar.className = "avatar avatar-host";
  const initials = document.createElement("span");
  initials.textContent = player.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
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

function renderRolePicker() {
  const picker = document.querySelector("#role-picker");
  const groups = [
    ["village", "Village"],
    ["werewolf", "Werewolf"],
    ["neutral", "Neutral"],
  ];
  if (document.querySelector("#dual-role-mode").checked) groups.push(["additional", "Additional"]);
  const fragment = document.createDocumentFragment();

  for (const [team, label] of groups) {
    const definitions = availableRoles.filter((role) => role.team === team);
    const section = document.createElement("section");
    section.className = "role-group";
    const heading = document.createElement("h3");
    heading.textContent = label;
    section.append(heading);

    for (const role of definitions) {
      const row = document.createElement("div");
      row.className = "role-option";
      row.title = role.description;

      const information = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = role.name;
      const support = document.createElement("small");
      support.textContent = role.automated ? "automatisch" : "host-begeleid";
      information.append(name, support);

      const controls = document.createElement("div");
      controls.className = "counter";
      const minus = counterButton("−", () => changeRoleCount(role.id, -1));
      const count = document.createElement("span");
      count.dataset.roleCount = role.id;
      count.textContent = selectedRoleCounts[role.id] || 0;
      const plus = counterButton("+", () => changeRoleCount(role.id, 1));
      controls.append(minus, count, plus);
      row.append(information, controls);
      section.append(row);
    }
    fragment.append(section);
  }

  picker.replaceChildren(fragment);
  updateRoleTotal();
}

function counterButton(label, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ghost small counter-button";
  button.textContent = label;
  button.addEventListener("click", handler);
  return button;
}

function changeRoleCount(roleId, delta) {
  automaticRoleSetup = false;
  selectedRoleCounts[roleId] = Math.max(0, (selectedRoleCounts[roleId] || 0) + delta);
  const count = document.querySelector(`[data-role-count="${roleId}"]`);
  if (count) count.textContent = selectedRoleCounts[roleId];
  updateRoleTotal();
  updateAutomaticSetupButton();
}

function updateRoleTotal() {
  const total = Object.values(selectedRoleCounts).reduce((sum, count) => sum + count, 0);
  const target = latestPlayerCount * (document.querySelector("#dual-role-mode").checked ? 2 : 1);
  const totalElement = document.querySelector("#role-total");
  totalElement.textContent = `${total} van ${target} rollen gekozen`;
  totalElement.classList.toggle("invalid", total !== target);
}

function applyBasicPreset() {
  automaticRoleSetup = true;
  populateAutomaticRoles();
}

function populateAutomaticRoles() {
  for (const role of availableRoles) selectedRoleCounts[role.id] = 0;
  if (latestPlayerCount > 0) {
    const wolves = Math.max(1, Math.min(Math.floor((latestPlayerCount - 1) / 2), Math.round(latestPlayerCount / 4)));
    selectedRoleCounts.werewolf = wolves;
    let remaining = latestPlayerCount - wolves;
    const priority = [
      "seer", ...(latestPlayerCount >= 6 ? ["cupid"] : []), "doctor", "guardian_angel", "witch",
      "doppelganger", "thief", "necromancer", "hierophant", "mortician", "apprentice_seer",
      "lycan", "fool", "tanner", "minion",
    ];
    for (const roleId of priority) {
      if (!remaining) break;
      if (!availableRoles.some((role) => role.id === roleId)) continue;
      selectedRoleCounts[roleId] = (selectedRoleCounts[roleId] || 0) + 1;
      remaining -= 1;
    }
    if (remaining >= 2 && availableRoles.some((role) => role.id === "mason")) {
      selectedRoleCounts.mason = 2;
      remaining -= 2;
    }
    const repeatRoles = ["doctor", "guardian_angel", "seer", "lycan", "hierophant", "mortician"];
    for (let index = 0; remaining > 0; index += 1) {
      const roleId = repeatRoles[index % repeatRoles.length];
      selectedRoleCounts[roleId] = (selectedRoleCounts[roleId] || 0) + 1;
      remaining -= 1;
    }
    if (document.querySelector("#dual-role-mode").checked && selectedRoleCounts.sheriff !== undefined) {
      selectedRoleCounts.sheriff = latestPlayerCount;
    }
  }
  renderRolePicker();
  updateAutomaticSetupButton();
}

function updateAutomaticSetupButton() {
  const button = document.querySelector("#basic-preset-button");
  button.textContent = automaticRoleSetup ? "Automatisch ingesteld" : "Herstel automatisch";
}

function phasePrompt(phase) {
  return {
    lobby: "Laat iedereen de spelerlink openen.",
    night_wolves: "Iedereen sluit de ogen. De weerwolven maken hun keuze op hun gsm.",
    night_seer: "De ziener maakt in stilte een keuze op de gsm.",
    dawn: "Iedereen mag de ogen openen.",
    day_discussion: "Wie gedraagt zich verdacht? Tijd om te overleggen.",
    day_vote: "Iedere levende speler stemt op de gsm.",
    day_result: "De stemming is afgelopen.",
    ended: "Bedankt voor het spelen.",
  }[phase] || "";
}

function advanceLabel(phase) {
  return {
    night_wolves: "Naar de ziener",
    night_seer: "Laat het dorp ontwaken",
    dawn: "Start de bespreking",
    day_discussion: "Start de stemming",
    day_vote: "Toon de uitslag",
    day_result: "Start de volgende nacht",
  }[phase] || "Volgende fase";
}

document.querySelector("#start-button").addEventListener("click", async () => {
  hostError.textContent = "";
  try {
    await request("/api/host/start", {
      method: "POST",
      body: JSON.stringify({
        roleCounts: selectedRoleCounts,
        dualRoleMode: document.querySelector("#dual-role-mode").checked,
      }),
    });
  } catch (error) {
    hostError.textContent = error.message;
  }
});

document.querySelector("#basic-preset-button").addEventListener("click", applyBasicPreset);
document.querySelector("#dual-role-mode").addEventListener("change", () => {
  applyBasicPreset();
});

document.querySelector("#advance-button").addEventListener("click", async () => {
  hostError.textContent = "";
  try {
    await request("/api/host/advance", { method: "POST", body: "{}" });
  } catch (error) {
    hostError.textContent = error.message;
  }
});

document.querySelector("#reset-button").addEventListener("click", async () => {
  if (!confirm("Alle spelers verwijderen en een nieuw spel starten?")) return;
  try {
    await request("/api/host/reset", { method: "POST", body: "{}" });
  } catch (error) {
    hostError.textContent = error.message;
  }
});

if (!hostKey) {
  hostError.textContent = "Ongeldige hostlink. Open de volledige hostlink uit de terminal.";
} else {
  fetch("/api/roles")
    .then((response) => response.json())
    .then((data) => {
      availableRoles = data.roles;
      populateAutomaticRoles();
    })
    .catch(() => {
      hostError.textContent = "De rollenlijst kon niet worden geladen.";
    });
  const source = new EventSource(`/api/events?key=${encodeURIComponent(hostKey)}`);
  source.addEventListener("open", () => setConnected(true));
  source.addEventListener("error", () => setConnected(false));
  source.addEventListener("state", (event) => render(JSON.parse(event.data)));
}
