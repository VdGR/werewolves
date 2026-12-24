// Python-server-only host simplification and unified-night wording.
document.body.classList.add("python-ui");

const pythonRolePicker = document.querySelector("#role-picker");
pythonRolePicker.classList.add("python-collapsed");

const pythonRoleToggle = document.createElement("button");
pythonRoleToggle.type = "button";
pythonRoleToggle.className = "ghost small";
pythonRoleToggle.textContent = "Rollen aanpassen";
pythonRoleToggle.addEventListener("click", () => {
  const collapsed = pythonRolePicker.classList.toggle("python-collapsed");
  pythonRoleToggle.textContent = collapsed ? "Rollen aanpassen" : "Rollen verbergen";
});
document.querySelector(".role-setup-heading").append(pythonRoleToggle);

const pythonBaseRolePicker = renderRolePicker;
renderRolePicker = function renderPythonRolePicker() {
  pythonBaseRolePicker();
  const groupNames = { Village: "Dorp", Werewolf: "Weerwolven", Neutral: "Neutraal", Additional: "Extra rollen" };
  for (const heading of document.querySelectorAll("#role-picker .role-group h3")) {
    heading.textContent = groupNames[heading.textContent] || heading.textContent;
  }
  for (const counter of document.querySelectorAll("[data-role-count]")) {
    const role = availableRoles.find((definition) => definition.id === counter.dataset.roleCount);
    const support = counter.closest(".role-option")?.querySelector("small");
    if (!role || !support) continue;
    support.className = `python-support-badge ${role.implementation || "host"}`;
    support.textContent = {
      automatic: "Volledig",
      partial: "Deels",
      host: "Spelleider",
    }[role.implementation] || "Spelleider";
    support.title = {
      automatic: "De Python-server verwerkt deze rol volledig.",
      partial: "De basisactie werkt; de spelleider verwerkt de speciale kracht.",
      host: "De spelleider verwerkt deze kracht volgens de kaarttekst.",
    }[role.implementation] || "De spelleider verwerkt deze kracht.";
    const unavailable = latestPlayerCount < (role.minimumPlayers || 4);
    const row = counter.closest(".role-option");
    row?.classList.toggle("python-role-unavailable", unavailable);
    const buttons = [...(row?.querySelectorAll("button") || [])];
    if (buttons[0]) buttons[0].disabled = unavailable && !(selectedRoleCounts[role.id] > 0);
    if (buttons[1]) buttons[1].disabled = unavailable;
    if (unavailable) support.textContent = `Vanaf ${role.minimumPlayers} spelers`;
  }
};

const pythonActionList = document.createElement("div");
pythonActionList.className = "python-action-list";
document.querySelector("#game-controls > div").append(pythonActionList);

const pythonNarratorLog = document.createElement("div");
pythonNarratorLog.className = "card python-narrator-log hidden";
document.querySelector("#winner-card").before(pythonNarratorLog);

const pythonNarratorGuide = document.createElement("section");
pythonNarratorGuide.className = "card python-narrator-guide hidden";
document.querySelector("#game-controls").before(pythonNarratorGuide);

const pythonRematchButton = document.createElement("button");
pythonRematchButton.type = "button";
pythonRematchButton.className = "primary python-rematch-button";
pythonRematchButton.textContent = "Nieuw spel met dezelfde spelers";
pythonRematchButton.addEventListener("click", async () => {
  pythonRematchButton.disabled = true;
  hostError.textContent = "";
  try {
    await request("/api/host/rematch", { method: "POST", body: "{}" });
  } catch (error) {
    hostError.textContent = error.message;
    pythonRematchButton.disabled = false;
  }
});

const pythonBasePhasePrompt = phasePrompt;
phasePrompt = function pythonPhasePrompt(phase) {
  if (phase === "night_wolves") return "Alle automatische nachtrollen kiezen nu tegelijk op hun eigen gsm.";
  return pythonBasePhasePrompt(phase);
};

const pythonBaseAdvanceLabel = advanceLabel;
advanceLabel = function pythonAdvanceLabel(phase) {
  if (phase === "night_wolves") return "Rond de nacht af";
  return pythonBaseAdvanceLabel(phase);
};

const pythonBaseHostRender = render;
render = function renderPythonHostState(state) {
  pythonBaseHostRender(state);
  if (state.phase === "ended") document.querySelector("#winner-card").append(pythonRematchButton);
  const actionRows = (state.actionStatus || []).map((action) => {
    const row = document.createElement("div");
    row.className = `python-action-row ${action.submitted ? "complete" : "pending"}`;
    const marker = document.createElement("span");
    marker.className = "python-action-marker";
    marker.textContent = action.submitted ? "✓" : "…";
    const details = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = action.name;
    const ability = document.createElement("small");
    ability.textContent = action.ability;
    details.append(name, ability);
    if (action.detail) {
      const choice = document.createElement("span");
      choice.className = "python-action-detail";
      choice.textContent = action.detail;
      details.append(choice);
    }
    row.append(marker, details);
    return row;
  });
  pythonActionList.replaceChildren(...actionRows);

  const guide = state.narratorGuide;
  pythonNarratorGuide.classList.toggle("hidden", !guide || state.phase === "lobby");
  if (guide && state.phase !== "lobby") {
    const eyebrow = document.createElement("p");
    eyebrow.className = "eyebrow";
    eyebrow.textContent = "Privé voor de verteller";
    const guideTitle = document.createElement("h3");
    guideTitle.textContent = guide.title;
    const intro = document.createElement("p");
    intro.className = "python-guide-intro";
    intro.textContent = guide.intro;
    const steps = document.createElement("ol");
    steps.className = "python-guide-steps";
    steps.replaceChildren(...(guide.steps || []).map((step) => {
      const item = document.createElement("li");
      item.className = `python-guide-step ${step.mode || "say"}`;
      const heading = document.createElement("strong");
      heading.textContent = step.title;
      const explanation = document.createElement("span");
      explanation.textContent = step.text;
      item.append(heading, explanation);
      return item;
    }));
    pythonNarratorGuide.replaceChildren(eyebrow, guideTitle, intro, steps);
  }

  const narratorEntries = state.narratorLog || [];
  pythonNarratorLog.classList.toggle("hidden", !narratorEntries.length || state.phase === "night_wolves");
  if (narratorEntries.length && state.phase !== "night_wolves") {
    const heading = document.createElement("strong");
    heading.textContent = "Vertellersamenvatting van de laatste nacht";
    const list = document.createElement("ul");
    list.replaceChildren(...narratorEntries.map((entry) => {
      const item = document.createElement("li");
      item.textContent = entry;
      return item;
    }));
    pythonNarratorLog.replaceChildren(heading, list);
  }

  const progress = state.actionProgress || { submitted: 0, total: 0 };
  const waiting = progress.total > progress.submitted;
  const advance = document.querySelector("#advance-button");
  advance.disabled = state.phase === "night_wolves" && waiting;
  advance.title = advance.disabled ? "Wacht tot alle nachtacties zijn voltooid" : "";
};
