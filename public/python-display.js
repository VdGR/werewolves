// Python-server-only display behavior: keep the host controller QR visible.
document.body.classList.add("python-ui");
document.querySelector("#host-qr-placeholder").remove();
document.querySelector("#host-qr-private").classList.remove("hidden");

const pythonDisplayRoleReveal = document.createElement("section");
pythonDisplayRoleReveal.className = "card python-role-reveal hidden";
document.querySelector("#winner-card").before(pythonDisplayRoleReveal);

const pythonBaseDisplayRender = render;
render = function renderPythonDisplayState(state) {
  pythonBaseDisplayRender(state);
  pythonDisplayRoleReveal.classList.toggle("hidden", state.phase !== "ended");
  if (state.phase === "ended") {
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
    pythonDisplayRoleReveal.replaceChildren(heading, grid);
  }
  document.querySelectorAll("#roster .display-player").forEach((row, index) => {
    if (!state.players[index]?.publicTitles?.includes("Sheriff")) return;
    const badge = document.createElement("span");
    badge.className = "python-public-title";
    badge.textContent = "★ Sheriff";
    row.append(badge);
  });
  document.querySelectorAll("#village-scene .village-character").forEach((character, index) => {
    if (!state.players[index]?.publicTitles?.includes("Sheriff")) return;
    const badge = document.createElement("span");
    badge.className = "python-character-title";
    badge.textContent = "★";
    badge.title = "Sheriff";
    character.append(badge);
  });
};
