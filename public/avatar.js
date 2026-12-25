(function avatarModule(globalScope) {
  "use strict";

  const backgrounds = ["#7c3aed", "#db2777", "#e4572e", "#d69e00", "#168a72", "#1677b8", "#4657c8", "#9b3f96"];
  const skins = ["#ffd7b5", "#efb184", "#c9825b", "#9b5b3d", "#6e3f2d", "#f2c49e"];
  const hairs = ["#2b1b19", "#5a3325", "#b7662f", "#e8c15a", "#23283b", "#713b72"];

  function avatarHash(value) {
    let hash = 2166136261;
    for (const character of String(value || "speler")) {
      hash ^= character.codePointAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function avatarTraits(value) {
    const seed = avatarHash(value);
    return {
      background: backgrounds[seed % backgrounds.length],
      skin: skins[(seed >>> 3) % skins.length],
      hair: hairs[(seed >>> 7) % hairs.length],
      face: (seed >>> 11) % 4,
      eyes: (seed >>> 15) % 4,
      mouth: (seed >>> 19) % 6,
      hairStyle: (seed >>> 23) % 5,
    };
  }

  function renderGeneratedAvatar(container, player) {
    const documentRef = container.ownerDocument;
    const traits = avatarTraits(player?.id || player?.name);
    container.classList.add("avatar-generated");
    container.style.setProperty("--avatar-bg", traits.background);
    container.style.setProperty("--avatar-skin", traits.skin);
    container.style.setProperty("--avatar-hair", traits.hair);

    const character = documentRef.createElement("span");
    character.className = `generated-character face-${traits.face}`;
    character.setAttribute("aria-hidden", "true");
    const ears = documentRef.createElement("span");
    ears.className = "generated-ears";
    const face = documentRef.createElement("span");
    face.className = "generated-face";
    const hair = documentRef.createElement("span");
    hair.className = `generated-hair hair-${traits.hairStyle}`;
    const eyes = documentRef.createElement("span");
    eyes.className = `generated-eyes eyes-${traits.eyes}`;
    eyes.append(documentRef.createElement("i"), documentRef.createElement("i"));
    const mouth = documentRef.createElement("span");
    mouth.className = `generated-mouth mouth-${traits.mouth}`;
    face.append(hair, eyes, mouth);
    character.append(ears, face);
    container.append(character);
  }

  const api = { avatarHash, avatarTraits, renderGeneratedAvatar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (globalScope) Object.assign(globalScope, api);
})(typeof window !== "undefined" ? window : null);
