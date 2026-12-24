const roles = [
  // Village roles
  role("witch", "Witch", "village", "active", "Has one kill potion and one revive potion for the entire game."),
  role("villager", "Villager", "village", "passive", "Has no special ability.", { automated: true }),
  role("seer", "Seer", "village", "active", "Chooses a player each night and learns whether they are good or evil.", { automated: true, investigation: true }),
  role("apprentice_seer", "Apprentice Seer", "village", "triggered", "Becomes the Seer when the Seer dies."),
  role("fool", "Fool", "neutral", "win-condition", "Wins by being eliminated during the day; this does not stop other winners."),
  role("hunter", "Hunter", "village", "triggered", "Chooses another player to die when the Hunter dies."),
  role("mason", "Mason", "village", "information", "Masons identify each other on the first night.", { minimum: 2 }),
  role("doctor", "Doctor", "village", "active", "Protects one player from a Werewolf attack each night; may successfully protect themselves once."),
  role("old_man", "Old Man", "village", "triggered", "Dies after too many successful heals have prevented deaths."),
  role("diseased", "Diseased", "village", "triggered", "When attacked at night, chooses one of the attackers to die."),
  role("lawyer", "Lawyer", "village", "active", "Protects one player from daytime elimination and cannot choose the same player twice in a row."),
  role("scapegoat", "Scapegoat", "village", "triggered", "Is eliminated instead when the daytime vote is exactly tied."),
  role("hapless_victim", "Hapless Victim", "village", "triggered", "Dies in place of a player seated directly beside them."),
  role("hangman", "Hangman", "village", "triggered", "Causes another daytime vote whenever a Werewolf-team player is eliminated."),
  role("martyr", "Martyr", "village", "reaction", "May sacrifice themselves in place of the player selected for daytime elimination."),
  role("priest", "Priest", "village", "active", "Places a lasting shield that blocks the next Werewolf attack against its target."),
  role("necromancer", "Necromancer", "village", "active", "May revive one recently deceased player once per game."),
  role("old_crone", "Old Crone", "village", "active", "Silences one player for the following day and cannot choose the same player twice in a row."),
  role("hierophant", "Hierophant", "village", "information", "Learns how many Werewolf-team players remain alive."),
  role("spellcaster", "Spellcaster", "village", "active", "May mute one player once and prevent one player from voting once."),
  role("insomniac", "Insomniac", "village", "active", "May go for a walk once and learn the nearest Werewolf."),
  role("lycan", "Lycan", "village", "passive", "Is a Villager but appears evil to the Seer.", { automated: true, appearsEvil: true }),
  role("mortician", "Mortician", "village", "information", "Learns the cause of each death."),
  role("scryer", "Scryer", "village", "active", "Searches for the Seer and gains Seer powers after finding them."),
  role("noble", "Noble", "village", "triggered", "Causes the next day phase to be skipped when killed."),
  role("aura_seer", "Aura Seer", "village", "active", "Learns whether a chosen player has a special ability."),
  role("thief", "Thief", "village", "active", "On the first night, swaps role cards with one chosen player; that player becomes the Thief."),

  // Werewolf roles
  role("werewolf", "Werewolf", "werewolf", "active", "Votes with the pack to attack a player each night.", { automated: true, isWolf: true, packVoter: true }),
  role("alpha_werewolf", "Alpha Werewolf", "werewolf", "triggered", "On death, chooses another player to die.", { isWolf: true, packVoter: true }),
  role("big_bad_wolf", "Big Bad Wolf", "werewolf", "active", "A powerful Werewolf that may receive an additional night attack while the pack is intact.", { isWolf: true, packVoter: true }),
  role("mystic_wolf", "Mystic Wolf", "werewolf", "active", "Votes with the pack and may inspect another player's exact role.", { isWolf: true, packVoter: true, investigation: true }),
  role("omega_wolf", "Omega Wolf", "werewolf", "constraint", "Must say the word ‘Werewolf’ at least once each day.", { isWolf: true, packVoter: true }),
  role("sorcerer", "Sorcerer", "neutral", "active", "Attempts to dominate a Werewolf and then directs that Werewolf's attacks."),
  role("poisoner", "Poisoner", "werewolf", "active", "May poison a player every second night; untreated poison kills after two nights."),
  role("minion", "Minion", "werewolf", "information", "Supports the Werewolf team without being a Werewolf."),
  role("fallen_angel", "Fallen Angel", "werewolf", "active", "Makes a separate unstoppable attack each night."),
  role("lone_wolf", "Lone Wolf", "werewolf", "win-condition", "Wins only if they are the last surviving Werewolf when the Werewolf team wins.", { isWolf: true, packVoter: true }),
  role("wolf_cub", "Wolf Cub", "werewolf", "triggered", "If eliminated during the day, the pack gets two victims the following night.", { isWolf: true, packVoter: true }),
  role("remorseful_werewolf", "Remorseful Werewolf", "village", "active", "Wakes with the pack but secretly wins with the Village.", { isWolf: true, packVoter: true }),

  // Neutral roles
  role("murderer", "Murderer", "neutral", "triggered", "After being eliminated during the day, chooses another player to die."),
  role("tanner", "Tanner", "neutral", "win-condition", "Uses the common Tanner objective: be eliminated by the Village vote."),
  role("doppelganger", "Doppelgänger", "neutral", "active", "Copies another player's role."),
  role("arsonist", "Arsonist", "neutral", "active", "Marks players and later ignites them; exact timing is host-configured."),
  role("cupid", "Cupid", "neutral", "active", "Links two Lovers on the first night; if either dies, the other dies too."),
  role("orphan", "Orphan", "neutral", "active", "Sleeps beside another player each night and shares death or healing with them."),
  role("guardian_angel", "Guardian Angel", "village", "active", "Protects one player each night."),
  role("hoodlum", "Hoodlum", "neutral", "win-condition", "Chooses two targets and wins by surviving until both are dead and the Village defeats the Werewolves."),

  // Additional roles are layered on top of a primary role in the tabletop rules.
  role("sheriff", "Sheriff", "additional", "additional", "An overt daytime title with an extra voting power."),
  role("ghost", "Ghost", "additional", "additional", "The first dead player may leave a highly restricted letter clue after each later death."),
];

function role(id, name, team, abilityType, description, options = {}) {
  return Object.freeze({
    id,
    name,
    team,
    abilityType,
    description,
    automated: false,
    isWolf: false,
    packVoter: false,
    investigation: false,
    appearsEvil: false,
    minimum: 1,
    ...options,
  });
}

const roleMap = new Map(roles.map((definition) => [definition.id, definition]));

function getRole(id) {
  return roleMap.get(id);
}

const incompatibleGroups = [
  new Set(["seer", "aura_seer", "hierophant", "insomniac", "mortician", "scryer", "mystic_wolf"]),
  new Set(["doctor", "priest", "guardian_angel", "witch"]),
  new Set(["hunter", "murderer", "alpha_werewolf", "diseased"]),
  new Set(["big_bad_wolf", "fallen_angel", "poisoner", "witch"]),
  new Set(["cupid", "orphan"]),
];

const incompatiblePairs = new Set([
  pairKey("witch", "spellcaster"),
  pairKey("fool", "tanner"),
  pairKey("scapegoat", "martyr"),
  pairKey("lone_wolf", "minion"),
]);

function pairKey(firstId, secondId) {
  return [firstId, secondId].sort().join(":");
}

function areRolesCompatible(firstId, secondId) {
  if (firstId === secondId) return false;
  const first = getRole(firstId);
  const second = getRole(secondId);
  if (!first || !second) return false;
  if (first.team === "additional" && second.team === "additional") return false;
  if (first.team !== "additional" && second.team !== "additional") {
    if (first.team !== second.team) return false;
    if (first.team === "neutral") return false;
  }
  if (incompatiblePairs.has(pairKey(firstId, secondId))) return false;
  return !incompatibleGroups.some((group) => group.has(firstId) && group.has(secondId));
}

function publicRole(definition) {
  return {
    id: definition.id,
    name: definition.name,
    team: definition.team,
    abilityType: definition.abilityType,
    description: definition.description,
    automated: definition.automated,
    minimum: definition.minimum,
  };
}

module.exports = { roles, getRole, publicRole, areRolesCompatible };
