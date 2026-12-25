const tokenKey = "lan-werewolves-player-token";
const query = new URLSearchParams(location.search);
const demoToken = query.get("demoToken");
const demoSlot = Math.max(1, Number(query.get("demoSlot")) || 1);
let token = demoToken || localStorage.getItem(tokenKey);
let eventSource = null;
let demoPollTimer = null;
let demoPollStart = null;
let rolesRevealed = false;
let previousRoleSignature = "";
let avatarDataUrl = null;
let avatarProcessing = null;

const joinView = document.querySelector("#join-view");
const gameView = document.querySelector("#game-view");
const connection = document.querySelector("#connection");
const joinForm = document.querySelector("#join-form");
const resumeForm = document.querySelector("#resume-form");
const joinError = document.querySelector("#join-error");

async function request(path, options = {}) {
  const response = await fetch(path, {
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
  joinView.classList.add("hidden");
  gameView.classList.remove("hidden");

  document.querySelector("#round").textContent = state.round ? `Ronde ${state.round}` : "Wachten op spelers";
  document.querySelector("#phase-title").textContent = state.phaseLabel;
  document.querySelector("#instruction").textContent = state.instruction;
  document.querySelector("#resume-code").textContent = state.self.resumeCode;

  const roleCard = document.querySelector("#role-card");
  if (state.self.roleInfo.length) {
    const roleSignature = state.self.roleInfo.map((role) => role.id).join(":");
    if (roleSignature !== previousRoleSignature) {
      rolesRevealed = false;
      previousRoleSignature = roleSignature;
    }
    roleCard.classList.remove("hidden");
    document.querySelector("#role-cover-title").textContent = state.self.roleInfo.length === 2
      ? "Jouw twee rollen liggen klaar"
      : "Jouw rol ligt klaar";
    const roleList = document.querySelector("#role-list");
    roleList.replaceChildren(...state.self.roleInfo.map((details) => {
      const item = document.createElement("article");
      item.className = `player-role team-${details.team}`;

      const header = document.createElement("header");
      const identity = document.createElement("div");
      const team = document.createElement("span");
      team.className = "role-team";
      team.textContent = teamLabel(details.team);
      const name = document.createElement("h3");
      name.textContent = details.name;
      identity.append(team, name);
      const emblem = document.createElement("span");
      emblem.className = "role-emblem";
      emblem.textContent = roleEmblem(details.team);
      emblem.setAttribute("aria-hidden", "true");
      header.append(identity, emblem);

      const abilityHeading = document.createElement("h4");
      abilityHeading.textContent = "Wat kan je?";
      const description = document.createElement("p");
      description.textContent = details.description;

      const metadata = document.createElement("div");
      metadata.className = "role-metadata";
      metadata.append(
        metadataChip(abilityTypeLabel(details.abilityType)),
        metadataChip(details.automated ? "Server verwerkt je actie" : "Host begeleidt deze kracht")
      );

      item.append(header, abilityHeading, description, metadata);
      return item;
    }));
    const teammates = document.querySelector("#teammates");
    teammates.textContent = state.self.teammates.length
      ? `${state.self.teammateLabel}: ${state.self.teammates.map((player) => (
        `${player.name}${player.alive ? "" : " (uitgeschakeld)"}`
      )).join(", ")}`
      : "";
    updateRoleVisibility();
  } else {
    roleCard.classList.add("hidden");
  }

  const visionCard = document.querySelector("#vision-card");
  if (state.vision) {
    visionCard.classList.remove("hidden");
    visionCard.innerHTML = `<span class="eyebrow">Jouw visioen</span><strong>${escapeHtml(state.vision.name)} is ${state.vision.isWerewolf ? "een weerwolf" : "geen weerwolf"}.</strong>`;
  } else {
    visionCard.classList.add("hidden");
  }

  const actionCard = document.querySelector("#action-card");
  const targets = document.querySelector("#targets");
  if (state.targets.length) {
    actionCard.classList.remove("hidden");
    targets.replaceChildren(...state.targets.map((target) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `target-button${target.id === state.selectedTargetId ? " selected" : ""}`;
      button.textContent = target.name;
      button.addEventListener("click", () => submitAction(target.id));
      return button;
    }));
    document.querySelector("#action-status").textContent = state.selectedTargetId ? "Je keuze is opgeslagen. Je kunt ze nog wijzigen." : "Tik op een naam om te kiezen.";
  } else {
    actionCard.classList.add("hidden");
  }

  const players = document.querySelector("#players");
  players.replaceChildren(...state.players.map((player) => {
    const chip = document.createElement("span");
    chip.className = `player-chip${player.alive ? "" : " dead"}`;
    const name = document.createElement("span");
    name.textContent = player.name;
    chip.append(createAvatar(player), name);
    return chip;
  }));
}

function createAvatar(player) {
  const avatar = document.createElement("span");
  avatar.className = "avatar avatar-small";
  if (player.avatarVersion) {
    const image = document.createElement("img");
    image.src = `/api/avatar/${encodeURIComponent(player.id)}?v=${encodeURIComponent(player.avatarVersion)}`;
    image.alt = "";
    avatar.append(image);
  } else {
    const initials = document.createElement("span");
    initials.textContent = player.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
    avatar.append(initials);
  }
  return avatar;
}

async function createAvatarDataUrl(file) {
  if (!file.type.startsWith("image/")) throw new Error("Kies een geldige afbeelding.");
  if (file.size > 15_000_000) throw new Error("Deze foto is te groot.");

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();

    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/jpeg", 0.82);
    if (result.length > 2_600_000) throw new Error("Deze foto blijft te groot na verkleinen.");
    return result;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function teamLabel(team) {
  return {
    village: "Team Dorp",
    werewolf: "Team Weerwolf",
    neutral: "Eigen doel",
    additional: "Extra rol",
  }[team] || team;
}

function roleEmblem(team) {
  return { village: "⌂", werewolf: "☾", neutral: "◇", additional: "+" }[team] || "?";
}

function abilityTypeLabel(type) {
  return {
    active: "Actieve kracht",
    passive: "Passieve eigenschap",
    triggered: "Activeert automatisch",
    reaction: "Reactiekracht",
    information: "Informatierol",
    constraint: "Speciale spelregel",
    "win-condition": "Eigen winconditie",
    additional: "Extra kracht",
  }[type] || "Speciale rol";
}

function metadataChip(text) {
  const chip = document.createElement("span");
  chip.textContent = text;
  return chip;
}

function updateRoleVisibility() {
  document.querySelector("#role-cover").classList.toggle("hidden", rolesRevealed);
  document.querySelector("#role-private").classList.toggle("hidden", !rolesRevealed);
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = value;
  return element.innerHTML;
}

async function submitAction(targetId) {
  try {
    await request(`/api/action?token=${encodeURIComponent(token)}`, {
      method: "POST",
      body: JSON.stringify({ targetId }),
    });
  } catch (error) {
    document.querySelector("#action-status").textContent = error.message;
  }
}

function connect() {
  if (demoToken) {
    clearTimeout(demoPollStart);
    clearInterval(demoPollTimer);
    const poll = () => request(`/api/state?token=${encodeURIComponent(token)}`)
      .then((state) => {
        setConnected(true);
        render(state);
      })
      .catch(() => setConnected(false));
    demoPollStart = setTimeout(() => {
      poll();
      demoPollTimer = setInterval(poll, 1000);
    }, demoSlot * 140);
    return;
  }
  if (eventSource) eventSource.close();
  eventSource = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
  eventSource.addEventListener("open", () => setConnected(true));
  eventSource.addEventListener("error", () => setConnected(false));
  eventSource.addEventListener("state", (event) => render(JSON.parse(event.data)));
}

joinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  joinError.textContent = "";
  try {
    if (avatarProcessing) await avatarProcessing;
    const data = await request("/api/join", {
      method: "POST",
      body: JSON.stringify({
        name: new FormData(joinForm).get("name"),
        avatarDataUrl,
      }),
    });
    token = data.token;
    if (!demoToken) localStorage.setItem(tokenKey, token);
    render(data.state);
    connect();
  } catch (error) {
    joinError.textContent = error.message;
  }
});

document.querySelector("#avatar-input").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = document.querySelector("#avatar-status");
  status.textContent = "Foto voorbereiden…";
  avatarProcessing = createAvatarDataUrl(file)
    .then((result) => {
      avatarDataUrl = result;
      const preview = document.querySelector("#avatar-preview");
      const image = document.querySelector("#avatar-preview-image");
      image.src = result;
      image.classList.remove("hidden");
      preview.querySelector("span").classList.add("hidden");
      status.textContent = "Klaar · laptop zoekt straks je gezicht";
    })
    .catch((error) => {
      avatarDataUrl = null;
      status.textContent = error.message;
    })
    .finally(() => {
      avatarProcessing = null;
    });
});

resumeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const resumeError = document.querySelector("#resume-error");
  resumeError.textContent = "";
  try {
    const formData = new FormData(resumeForm);
    const data = await request("/api/resume", {
      method: "POST",
      body: JSON.stringify({
        name: formData.get("name"),
        resumeCode: formData.get("resumeCode"),
      }),
    });
    token = data.token;
    localStorage.setItem(tokenKey, token);
    render(data.state);
    connect();
  } catch (error) {
    resumeError.textContent = error.message;
  }
});

document.querySelector("#reveal-role-button").addEventListener("click", () => {
  rolesRevealed = true;
  updateRoleVisibility();
});

document.querySelector("#hide-role-button").addEventListener("click", () => {
  rolesRevealed = false;
  updateRoleVisibility();
});

if (token) {
  request(`/api/state?token=${encodeURIComponent(token)}`)
    .then((state) => {
      if (demoToken) render(state);
      connect();
    })
    .catch(() => {
      token = null;
      localStorage.removeItem(tokenKey);
    });
}
