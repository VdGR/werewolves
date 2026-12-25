const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("the required application files exist", () => {
  for (const file of ["server.js", "roles.js", "network.js", "avatar-processor.js", "demo-runner.js", "public/player.html", "public/host.html", "public/display.html", "public/demo.html", "public/avatar.js", "public/player.js", "public/host.js", "public/display.js", "public/demo.js", "public/styles.css"]) {
    assert.equal(fs.existsSync(path.join(__dirname, "..", file)), true, `${file} should exist`);
  }
});

test("generated avatar traits are stable and varied", () => {
  const { avatarTraits } = require("../public/avatar");
  assert.deepEqual(avatarTraits("player-a"), avatarTraits("player-a"));
  const variants = new Set(Array.from({ length: 12 }, (_, index) => JSON.stringify(avatarTraits(`player-${index}`))));
  assert.ok(variants.size >= 8);
});

test("network candidates prefer Wi-Fi and hide virtual interfaces", () => {
  const { getNetworkCandidates } = require("../network");
  const interfaces = {
    docker0: [{ family: "IPv4", address: "172.17.0.1", internal: false }],
    enp3s0: [{ family: "IPv4", address: "10.0.0.20", internal: false }],
    wlp2s0: [{ family: "IPv4", address: "192.168.1.42", internal: false }],
    lo: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
  };

  const candidates = getNetworkCandidates(interfaces);
  assert.deepEqual(candidates.map(({ address }) => address), ["192.168.1.42", "10.0.0.20"]);
  assert.equal(candidates[0].kind, "Wi-Fi");
  assert.ok(getNetworkCandidates(interfaces, true).some(({ interfaceName }) => interfaceName === "docker0"));
});

test("the role catalogue contains all clearly defined roles from the requested list", () => {
  const { roles } = require("../roles");
  assert.equal(roles.length, 49);
  assert.equal(new Set(roles.map((role) => role.id)).size, roles.length);
  assert.ok(roles.some((role) => role.id === "werewolf"));
  assert.ok(roles.some((role) => role.id === "ghost" && role.team === "additional"));
});

test("server source uses only approved dependencies", () => {
  const source = ["server.js", "avatar-processor.js"]
    .map((file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8"))
    .join("\n");
  const imports = [...source.matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1]);
  assert.ok(imports.length > 0);
  const approved = new Set(["qrcode", "sharp", "@tensorflow/tfjs", "@tensorflow-models/blazeface"]);
  assert.ok(imports.every((name) => name.startsWith("node:") || name.startsWith("./") || approved.has(name)));
});

test("dual-role compatibility prevents mixed teams and overpowered combinations", () => {
  const { areRolesCompatible } = require("../roles");
  assert.equal(areRolesCompatible("seer", "doctor"), true);
  assert.equal(areRolesCompatible("seer", "aura_seer"), false);
  assert.equal(areRolesCompatible("villager", "werewolf"), false);
  assert.equal(areRolesCompatible("werewolf", "alpha_werewolf"), true);
  assert.equal(areRolesCompatible("fool", "tanner"), false);
  assert.equal(areRolesCompatible("seer", "sheriff"), true);
});
