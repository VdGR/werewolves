// Python-server-only behavior. The Python server injects this after player.js.
document.body.classList.add("python-ui");

const pythonSessionCard = document.querySelector("#session-card");
pythonSessionCard.classList.add("python-compact-session");
pythonSessionCard.title = "Tik om je herstelcode te tonen";
pythonSessionCard.addEventListener("click", () => pythonSessionCard.classList.toggle("python-expanded"));

const pythonNightGuide = document.createElement("section");
pythonNightGuide.id = "python-night-guide";
pythonNightGuide.className = "card python-night-guide hidden";
document.querySelector("#action-card").before(pythonNightGuide);

const pythonSpecialCard = document.createElement("section");
pythonSpecialCard.id = "python-special-action";
pythonSpecialCard.className = "card python-special-action hidden";
document.querySelector("#action-card").before(pythonSpecialCard);

const pythonLoverCard = document.createElement("section");
pythonLoverCard.id = "python-lover-card";
pythonLoverCard.className = "card python-lover-card hidden";
document.querySelector("#role-card").after(pythonLoverCard);

const pythonRoleReveal = document.createElement("section");
pythonRoleReveal.id = "python-role-reveal";
pythonRoleReveal.className = "card python-role-reveal hidden";
document.querySelector(".village-card").before(pythonRoleReveal);
let pythonCupidSelection = new Set();
let pythonLatestSpecialAction = null;

async function pythonSubmitSpecial(payload) {
  const status = pythonSpecialCard.querySelector(".python-special-status");
  if (status) status.textContent = "Keuze opslaan…";
  try {
    await request(`/api/special-action?token=${encodeURIComponent(token)}`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (status) status.textContent = error.message;
  }
}

function renderPythonSpecialAction(action) {
  pythonLatestSpecialAction = action;
  pythonSpecialCard.classList.toggle("hidden", !action);
  if (!action) return;

  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.textContent = {
    witch: "Kracht van de Heks",
    cupid: "Kracht van Cupido",
    thief: "Kracht van de Dief",
    doppelganger: "Kracht van de Dubbelganger",
    guardian: "Kracht van de Beschermengel",
    doctor: "Kracht van de Dokter",
    necromancer: "Kracht van de Dodenbezweerder",
  }[action.kind] || "Speciale kracht";
  const title = document.createElement("strong");
  title.className = "python-special-title";
  const status = document.createElement("p");
  status.className = "python-special-status";

  if (action.submitted) {
    title.textContent = "Je keuze is opgeslagen";
    status.textContent = "Wacht tot de spelleider de nacht afrondt.";
    pythonSpecialCard.replaceChildren(eyebrow, title, status);
    return;
  }

  const controls = document.createElement("div");
  controls.className = "python-special-controls";
  if (action.kind === "witch") {
    title.textContent = "Gebruik maximaal één drankje deze nacht";
    if (action.waitingForWolves) {
      status.textContent = "Wacht tot de weerwolven hun slachtoffer hebben gekozen.";
    } else {
      status.textContent = action.wolfVictim
        ? `${action.wolfVictim.name} is aangevallen. Wil je ingrijpen?`
        : "De aanval heeft geen slachtoffer. Je kunt vergiftigen of passen.";
      if (action.canRevive) {
        const revive = document.createElement("button");
        revive.type = "button";
        revive.className = "primary";
        revive.textContent = `Red ${action.wolfVictim.name}`;
        revive.addEventListener("click", () => pythonSubmitSpecial({ choice: "revive" }));
        controls.append(revive);
      }
      if (action.canKill) {
        for (const target of action.targets) {
          const kill = document.createElement("button");
          kill.type = "button";
          kill.className = "danger small";
          kill.textContent = `Vergiftig ${target.name}`;
          kill.addEventListener("click", () => pythonSubmitSpecial({ choice: "kill", targetId: target.id }));
          controls.append(kill);
        }
      }
      const pass = document.createElement("button");
      pass.type = "button";
      pass.className = "ghost";
      pass.textContent = "Gebruik geen drankje";
      pass.addEventListener("click", () => pythonSubmitSpecial({ choice: "pass" }));
      controls.append(pass);
    }
  } else if (action.kind === "cupid") {
    title.textContent = "Kies precies twee geliefden";
    status.textContent = `${pythonCupidSelection.size} van 2 gekozen`;
    for (const target of action.targets) {
      const choice = document.createElement("button");
      choice.type = "button";
      choice.className = `target-button${pythonCupidSelection.has(target.id) ? " selected" : ""}`;
      choice.textContent = target.name;
      choice.addEventListener("click", () => {
        if (pythonCupidSelection.has(target.id)) pythonCupidSelection.delete(target.id);
        else if (pythonCupidSelection.size < 2) pythonCupidSelection.add(target.id);
        renderPythonSpecialAction(pythonLatestSpecialAction);
      });
      controls.append(choice);
    }
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "primary";
    confirm.disabled = pythonCupidSelection.size !== 2;
    confirm.textContent = "Bevestig geliefden";
    confirm.addEventListener("click", () => pythonSubmitSpecial({ targetIds: [...pythonCupidSelection] }));
    controls.append(confirm);
  } else if (action.kind === "thief") {
    title.textContent = "Van wie steel je de rolkaart?";
    status.textContent = "Jullie wisselen van hoofdrol zodra de nacht is afgerond.";
    for (const target of action.targets) {
      const steal = document.createElement("button");
      steal.type = "button";
      steal.className = "target-button";
      steal.textContent = target.name;
      steal.addEventListener("click", () => pythonSubmitSpecial({ targetId: target.id }));
      controls.append(steal);
    }
  } else if (action.kind === "doppelganger") {
    title.textContent = "Wiens hoofdrol kopieer je?";
    status.textContent = "De andere speler behoudt de rol. Jij krijgt dezelfde hoofdrol na deze nacht.";
    for (const target of action.targets) {
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "target-button";
      copy.textContent = target.name;
      copy.addEventListener("click", () => pythonSubmitSpecial({ targetId: target.id }));
      controls.append(copy);
    }
  } else if (action.kind === "guardian" || action.kind === "doctor") {
    title.textContent = "Wie bescherm je deze nacht?";
    status.textContent = action.kind === "doctor" && action.selfSaveUsed
      ? "Een wolvenaanval op je doelwit mislukt. Je kunt jezelf niet opnieuw kiezen."
      : "Een aanval van de weerwolven op deze speler mislukt.";
    for (const target of action.targets) {
      const protect = document.createElement("button");
      protect.type = "button";
      protect.className = "target-button";
      protect.textContent = target.name;
      protect.addEventListener("click", () => pythonSubmitSpecial({ targetId: target.id }));
      controls.append(protect);
    }
  } else if (action.kind === "necromancer") {
    title.textContent = "Wil je iemand terugbrengen?";
    status.textContent = "Je kunt deze kracht maar één keer in het hele spel gebruiken.";
    for (const target of action.targets) {
      const revive = document.createElement("button");
      revive.type = "button";
      revive.className = "primary";
      revive.textContent = `Breng ${target.name} terug`;
      revive.addEventListener("click", () => pythonSubmitSpecial({ choice: "revive", targetId: target.id }));
      controls.append(revive);
    }
    const pass = document.createElement("button");
    pass.type = "button";
    pass.className = "ghost";
    pass.textContent = "Bewaar mijn kracht";
    pass.addEventListener("click", () => pythonSubmitSpecial({ choice: "pass" }));
    controls.append(pass);
  }
  pythonSpecialCard.replaceChildren(eyebrow, title, status, controls);
}

const pythonBaseRender = render;
render = function renderPythonState(state) {
  if (state.sessionExpired) {
    localStorage.removeItem("lan-werewolves-player-token");
    location.reload();
    return;
  }
  document.body.dataset.phase = state.phase;
  pythonBaseRender(state);
  if (state.self?.roleInfo?.length) {
    rolesRevealed = true;
    updateRoleVisibility();
  }

  pythonLoverCard.classList.toggle("hidden", !state.self?.lover);
  if (state.self?.lover) {
    const heart = document.createElement("span");
    heart.className = "python-lover-heart";
    heart.textContent = "♥";
    heart.setAttribute("aria-hidden", "true");
    const details = document.createElement("div");
    const label = document.createElement("p");
    label.className = "eyebrow";
    label.textContent = "Jullie zijn geliefden";
    const name = document.createElement("strong");
    name.textContent = state.self.lover.name;
    const warning = document.createElement("p");
    warning.className = "muted";
    warning.textContent = state.self.lover.alive
      ? "Blijf samen in leven. Als één van jullie sterft, sterft de ander mee."
      : "Je geliefde is overleden.";
    details.append(label, name, warning);
    pythonLoverCard.replaceChildren(heart, details);
  }

  const revealRoles = state.phase === "ended";
  pythonRoleReveal.classList.toggle("hidden", !revealRoles);
  if (revealRoles) {
    const heading = document.createElement("h3");
    heading.textContent = "Alle rollen";
    const grid = document.createElement("div");
    grid.className = "python-role-reveal-grid";
    for (const player of state.players) {
      const card = document.createElement("div");
      card.className = `python-role-reveal-player${player.alive ? "" : " dead"}`;
      const name = document.createElement("strong");
      name.textContent = player.name;
      const roles = document.createElement("span");
      roles.textContent = player.revealedRoles?.map((role) => role.name).join(" + ") || "Onbekend";
      card.append(name, roles);
      grid.append(card);
    }
    pythonRoleReveal.replaceChildren(heading, grid);
  }

  const isNight = state.phase === "night_wolves";
  pythonNightGuide.classList.toggle("hidden", !isNight);
  if (isNight) {
    const eyebrow = document.createElement("p");
    eyebrow.className = "eyebrow";
    eyebrow.textContent = "Wat doe je deze nacht?";
    const roles = document.createElement("strong");
    roles.className = "python-night-role";
    roles.textContent = state.self.roleInfo.map((role) => role.name).join(" + ");
    const instruction = document.createElement("p");
    instruction.className = "python-night-instruction";
    instruction.textContent = state.instruction;
    pythonNightGuide.replaceChildren(eyebrow, roles, instruction);
  }
  renderPythonSpecialAction(state.specialAction);
  document.querySelectorAll("#players .player-chip").forEach((chip, index) => {
    const player = state.players[index];
    if (!player?.publicTitles?.includes("Sheriff")) return;
    const badge = document.createElement("span");
    badge.className = "python-public-title";
    badge.textContent = "★ Sheriff";
    chip.append(badge);
  });
  document.querySelector("#python-private-info")?.remove();
  if (state.self?.privateInfo?.length) {
    const info = document.createElement("div");
    info.id = "python-private-info";
    info.className = "python-private-info";
    for (const message of state.self.privateInfo) {
      const line = document.createElement("p");
      line.textContent = message;
      info.append(line);
    }
    document.querySelector("#role-private").append(info);
  }
  if (state.vision) {
    const card = document.querySelector("#vision-card");
    const label = document.createElement("span");
    label.className = "eyebrow";
    label.textContent = "Jouw visioen";
    const result = document.createElement("p");
    result.className = "python-vision-result";
    const name = document.createElement("strong");
    name.textContent = state.vision.name;
    const verdict = document.createElement("span");
    verdict.className = state.vision.isWerewolf ? "python-verdict wolf" : "python-verdict safe";
    verdict.textContent = state.vision.isWerewolf ? "weerwolf" : "geen weerwolf";
    result.append(name, verdict);
    card.replaceChildren(label, result);
  }
};
