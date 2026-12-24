// Python-server-only behavior. The Python server injects this after player.js.
document.body.classList.add("python-ui");

const pythonSessionCard = document.querySelector("#session-card");
pythonSessionCard.classList.add("python-compact-session");
pythonSessionCard.title = "Tik om je herstelcode te tonen";
pythonSessionCard.addEventListener("click", () => pythonSessionCard.classList.toggle("python-expanded"));

const pythonBaseRender = render;
render = function renderPythonState(state) {
  if (state.sessionExpired) {
    localStorage.removeItem("lan-werewolves-player-token");
    location.reload();
    return;
  }
  document.body.dataset.phase = state.phase;
  pythonBaseRender(state);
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
