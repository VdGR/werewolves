// Python-server-only display behavior: keep the host controller QR visible.
document.body.classList.add("python-ui");
document.querySelector("#host-qr-placeholder").remove();
document.querySelector("#host-qr-private").classList.remove("hidden");

const pythonBaseDisplayRender = render;
render = function renderPythonDisplayState(state) {
  pythonBaseDisplayRender(state);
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
