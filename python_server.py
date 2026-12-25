#!/usr/bin/env python3
"""Standalone Python server for LAN Werewolves.

Run with: python3 python_server.py
Optional: PORT=8080 HOST_KEY=MYSECRET PUBLIC_URL=http://192.168.1.20:8080 python3 python_server.py
"""

from __future__ import annotations

import base64
import io
import json
import mimetypes
import os
import queue
import random
import re
import secrets
import socket
import threading
import time
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse


ROOT = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT / "public"
PORT = int(os.environ.get("PORT", "3000"))
HOST_KEY = os.environ.get("HOST_KEY") or secrets.token_hex(3).upper()
PUBLIC_URL = os.environ.get("PUBLIC_URL", "").rstrip("/")

PHASE_LABELS = {
    "lobby": "Lobby",
    "night_wolves": "Nachtelijke acties",
    "night_seer": "De ziener wordt wakker",
    "dawn": "Het dorp wordt wakker",
    "day_discussion": "Bespreking in het dorp",
    "day_vote": "Het dorp stemt",
    "day_result": "Uitslag van de stemming",
    "ended": "Het spel is afgelopen",
}


def load_roles():
    """Read the canonical role catalogue without requiring Node.js."""
    source = (ROOT / "roles.js").read_text(encoding="utf-8")
    pattern = re.compile(
        r'role\("([^\"]+)",\s*"([^\"]+)",\s*"([^\"]+)",\s*'
        r'"([^\"]+)",\s*"([^\"]*)"(?:,\s*\{([^}]*)\})?\)',
    )
    result = []
    for role_id, name, team, ability_type, description, options in pattern.findall(source):
        role = {
            "id": role_id,
            "name": name,
            "team": team,
            "abilityType": ability_type,
            "description": description,
            "automated": False,
            "isWolf": False,
            "packVoter": False,
            "investigation": False,
            "appearsEvil": False,
            "minimum": 1,
        }
        for key, value in re.findall(r'(\w+)\s*:\s*(true|false|\d+)', options or ""):
            role[key] = value == "true" if value in ("true", "false") else int(value)
        result.append(role)
    if len(result) != 49:
        raise RuntimeError(f"Expected 49 roles in roles.js, found {len(result)}")
    return result


ROLES = load_roles()
ROLE_MAP = {role["id"]: role for role in ROLES}
DUTCH_ROLES = {
    "witch": ("Heks", "Heeft één gifdrank en één genezingsdrank voor het hele spel."),
    "villager": ("Dorpeling", "Heeft geen speciale kracht."),
    "seer": ("Ziener", "Kiest elke nacht één speler en ontdekt of die goed of slecht is."),
    "apprentice_seer": ("Leerling-ziener", "Neemt de kracht van de Ziener over wanneer de Ziener sterft."),
    "fool": ("Dwaas", "Wint door overdag verbannen te worden; het spel voor de andere spelers gaat verder."),
    "hunter": ("Jager", "Kiest bij zijn dood één andere speler die ook sterft."),
    "mason": ("Vrijmetselaar", "Vrijmetselaars kennen elkaar vanaf het begin."),
    "doctor": ("Dokter", "Beschermt elke nacht één speler tegen de aanval van de weerwolven en mag zichzelf één keer succesvol beschermen."),
    "old_man": ("Oude man", "Sterft nadat genezing te vaak een overlijden heeft voorkomen."),
    "diseased": ("Zieke", "Kiest één aanvaller die sterft wanneer de Zieke 's nachts wordt aangevallen."),
    "lawyer": ("Advocaat", "Beschermt één speler tegen verbanning en mag niet tweemaal na elkaar dezelfde speler kiezen."),
    "scapegoat": ("Zondebok", "Wordt zelf verbannen wanneer de dorpsstemming exact gelijk eindigt."),
    "hapless_victim": ("Ongelukkig slachtoffer", "Sterft in de plaats van een speler die direct naast hem of haar zit."),
    "hangman": ("Beul", "Veroorzaakt een nieuwe dorpsstemming wanneer een speler van Team Weerwolf wordt verbannen."),
    "martyr": ("Martelaar", "Kan zichzelf opofferen in de plaats van de speler die overdag wordt verbannen."),
    "priest": ("Priester", "Geeft een blijvend schild dat de volgende weerwolfaanval op het doelwit blokkeert."),
    "necromancer": ("Dodenbezweerder", "Kan één recent overleden speler eenmaal per spel tot leven wekken."),
    "old_crone": ("Oude vrouw", "Maakt één speler de volgende dag stil en mag niet tweemaal na elkaar dezelfde speler kiezen."),
    "hierophant": ("Hiërofant", "Ontdekt hoeveel spelers van Team Weerwolf nog leven."),
    "spellcaster": ("Tovenaar", "Kan eenmaal een speler het zwijgen opleggen en eenmaal een speler verhinderen te stemmen."),
    "insomniac": ("Slapeloze", "Kan eenmaal op wandel gaan en ontdekt dan de dichtstbijzijnde weerwolf."),
    "lycan": ("Lycan", "Is een Dorpeling, maar verschijnt voor de Ziener als slecht."),
    "mortician": ("Begrafenisondernemer", "Ontdekt de doodsoorzaak van iedere overleden speler."),
    "scryer": ("Waarzegger", "Zoekt naar de Ziener en krijgt diens kracht zodra die gevonden is."),
    "noble": ("Edelman", "Zorgt ervoor dat de volgende dagfase wordt overgeslagen wanneer hij of zij sterft."),
    "aura_seer": ("Aura-ziener", "Ontdekt of een gekozen speler een speciale kracht heeft."),
    "thief": ("Dief", "Wisselt in de eerste nacht van rolkaart met één gekozen speler; die speler wordt daarna de Dief."),
    "werewolf": ("Weerwolf", "Stemt iedere nacht samen met de roedel over een slachtoffer."),
    "alpha_werewolf": ("Alfaweerwolf", "Kiest bij zijn dood één andere speler die ook sterft."),
    "big_bad_wolf": ("Grote boze wolf", "Een krachtige weerwolf die een extra nachtelijke aanval kan krijgen zolang de roedel intact is."),
    "mystic_wolf": ("Mystieke wolf", "Stemt met de roedel en kan de exacte rol van een andere speler onderzoeken."),
    "omega_wolf": ("Omegawolf", "Moet iedere dag minstens eenmaal het woord ‘weerwolf’ zeggen."),
    "sorcerer": ("Magiër", "Probeert een weerwolf te beheersen en stuurt daarna diens aanvallen."),
    "poisoner": ("Gifmenger", "Kan om de twee nachten een speler vergiftigen; onbehandeld gif doodt na twee nachten."),
    "minion": ("Handlanger", "Steunt Team Weerwolf zonder zelf een weerwolf te zijn."),
    "fallen_angel": ("Gevallen engel", "Voert iedere nacht een afzonderlijke aanval uit die niet kan worden tegengehouden."),
    "lone_wolf": ("Eenzame wolf", "Wint alleen wanneer hij of zij de laatste levende weerwolf is wanneer Team Weerwolf wint."),
    "wolf_cub": ("Welp", "Geeft de roedel twee slachtoffers in de volgende nacht wanneer de Welp overdag wordt verbannen."),
    "remorseful_werewolf": ("Berouwvolle weerwolf", "Wordt wakker met de roedel, maar wint in het geheim met het Dorp."),
    "murderer": ("Moordenaar", "Kiest na een verbanning overdag één andere speler die ook sterft."),
    "tanner": ("Leerlooier", "Wint door tijdens de dorpsstemming verbannen te worden."),
    "doppelganger": ("Dubbelganger", "Kopieert de rol van een andere speler."),
    "arsonist": ("Brandstichter", "Merkt spelers en kan ze later in brand steken; de spelleider bepaalt het exacte moment."),
    "cupid": ("Cupido", "Koppelt in de eerste nacht twee geliefden; als één sterft, sterft de ander ook."),
    "orphan": ("Weeskind", "Slaapt iedere nacht naast een andere speler en deelt diens dood of genezing."),
    "guardian_angel": ("Beschermengel", "Beschermt iedere nacht één speler."),
    "hoodlum": ("Schurk", "Kiest twee doelwitten en wint door te overleven tot ze allebei dood zijn en het Dorp de weerwolven verslaat."),
    "sheriff": ("Sheriff", "Een publieke titel waarvan de stem overdag dubbel telt."),
    "ghost": ("Geest", "De eerste dode speler mag na ieder later overlijden een sterk beperkte letterhint achterlaten."),
}
if set(DUTCH_ROLES) != set(ROLE_MAP):
    raise RuntimeError("Every role must have a Dutch name and description.")
PUBLIC_ROLE_KEYS = ("id", "name", "team", "abilityType", "description", "automated", "minimum")
FULLY_AUTOMATED_ROLES = {
    "villager", "seer", "apprentice_seer", "fool", "tanner", "mason",
    "hierophant", "mortician", "lycan", "werewolf", "minion", "witch", "cupid", "sheriff", "thief",
    "guardian_angel", "doctor", "necromancer", "doppelganger",
}
PARTIALLY_AUTOMATED_ROLES = {
    "alpha_werewolf", "big_bad_wolf", "mystic_wolf", "omega_wolf",
    "lone_wolf", "wolf_cub", "remorseful_werewolf",
}
INCOMPATIBLE_GROUPS = [
    {"seer", "aura_seer", "hierophant", "insomniac", "mortician", "scryer", "mystic_wolf"},
    {"doctor", "priest", "guardian_angel", "witch", "necromancer"},
    {"witch", "cupid", "thief", "guardian_angel", "doctor", "necromancer"},
    {"hunter", "murderer", "alpha_werewolf", "diseased"},
    {"big_bad_wolf", "fallen_angel", "poisoner", "witch"},
    {"cupid", "orphan"},
]
INCOMPATIBLE_PAIRS = {
    frozenset(pair) for pair in [
        ("witch", "spellcaster"), ("fool", "tanner"),
        ("scapegoat", "martyr"), ("lone_wolf", "minion"),
    ]
}

NIGHT_GUIDE_ORDER = (
    "cupid", "doppelganger", "thief", "guardian_angel", "doctor", "priest", "orphan",
    "werewolf", "big_bad_wolf", "mystic_wolf", "sorcerer", "poisoner", "fallen_angel",
    "witch", "seer", "aura_seer", "scryer", "insomniac", "old_crone", "spellcaster",
    "necromancer", "arsonist",
)
DAY_GUIDE_ROLES = {
    "day_discussion": ("omega_wolf", "old_crone", "spellcaster", "ghost"),
    "day_vote": ("lawyer", "spellcaster", "sheriff"),
    "day_result": ("scapegoat", "martyr", "hangman", "hunter", "murderer", "alpha_werewolf", "noble"),
}
AUTOMATIC_ROLE_PRIORITY = (
    "seer", "cupid", "doctor", "guardian_angel", "witch", "doppelganger", "thief",
    "necromancer", "hierophant", "mortician", "apprentice_seer", "lycan", "fool", "tanner", "minion",
)
AUTOMATIC_REPEAT_ROLES = ("doctor", "guardian_angel", "seer", "lycan", "hierophant", "mortician")


def public_role(role):
    result = {key: role[key] for key in PUBLIC_ROLE_KEYS}
    result["englishName"] = role["name"]
    result["name"], result["description"] = DUTCH_ROLES[role["id"]]
    if role["id"] in FULLY_AUTOMATED_ROLES:
        result["implementation"] = "automatic"
    elif role["id"] in PARTIALLY_AUTOMATED_ROLES:
        result["implementation"] = "partial"
    else:
        result["implementation"] = "host"
    result["automated"] = result["implementation"] == "automatic"
    result["minimumPlayers"] = 6 if role["id"] == "cupid" else 4
    return result


def selectable_roles():
    """Only expose roles whose complete rules are enforced by the Python game."""
    return [role for role in ROLES if role["id"] in FULLY_AUTOMATED_ROLES]


def automatic_role_ids(player_count, werewolf_count=None, dual=False):
    """Build a balanced automatic setup, preferring implemented powers over Villagers."""
    maximum = max(1, (player_count - 1) // 2)
    recommended = max(1, int(player_count / 4 + 0.5))
    try:
        requested = int(werewolf_count) if werewolf_count else recommended
    except (TypeError, ValueError):
        requested = recommended
    wolf_count = min(max(1, requested), maximum)
    primary = ["werewolf"] * wolf_count
    remaining = player_count - wolf_count
    for role_id in AUTOMATIC_ROLE_PRIORITY:
        if not remaining:
            break
        if role_id == "cupid" and player_count < 6:
            continue
        primary.append(role_id)
        remaining -= 1
    if remaining >= 2:
        primary.extend(["mason", "mason"])
        remaining -= 2
    repeat_index = 0
    while remaining:
        primary.append(AUTOMATIC_REPEAT_ROLES[repeat_index % len(AUTOMATIC_REPEAT_ROLES)])
        repeat_index += 1
        remaining -= 1
    return primary + (["sheriff"] * player_count if dual else [])


def roles_compatible(first_id, second_id):
    if first_id == second_id or first_id not in ROLE_MAP or second_id not in ROLE_MAP:
        return False
    first, second = ROLE_MAP[first_id], ROLE_MAP[second_id]
    if first["team"] == second["team"] == "additional":
        return False
    if first["team"] != "additional" and second["team"] != "additional":
        if first["team"] != second["team"] or first["team"] == "neutral":
            return False
    if frozenset((first_id, second_id)) in INCOMPATIBLE_PAIRS:
        return False
    return not any(first_id in group and second_id in group for group in INCOMPATIBLE_GROUPS)


def new_game():
    return {
        "phase": "lobby", "round": 0, "players": [], "actions": {},
        "pendingNightVictimId": None, "lastEvent": None, "winner": None,
        "dualRoleMode": False, "revision": 0, "seerWasAssigned": False,
        "specialWinners": [], "specialActions": {}, "lovers": [], "thiefActors": [], "doppelgangerActors": [],
        "narratorLog": [], "recentlyDeadIds": [],
    }


game = new_game()
game_lock = threading.RLock()
clients = set()


def token(byte_count=12):
    return secrets.token_urlsafe(byte_count)


def player_by_id(player_id):
    return next((player for player in game["players"] if player["id"] == player_id), None)


def player_by_token(value):
    return next((player for player in game["players"] if player["token"] == value), None)


def player_roles(player):
    return [ROLE_MAP[role_id] for role_id in (player["role"], player["secondaryRole"]) if role_id]


def has_role(player, role_id):
    return role_id in (player["role"], player["secondaryRole"])


def has_property(player, prop):
    return any(role.get(prop) for role in player_roles(player))


def is_active_seer(player):
    if has_role(player, "seer"):
        return True
    if not has_role(player, "apprentice_seer") or not game["seerWasAssigned"]:
        return False
    return not any(candidate["alive"] and has_role(candidate, "seer") for candidate in game["players"])


def alive_players():
    return [player for player in game["players"] if player["alive"]]


def public_players():
    return [
        {
            **{key: player.get(key) for key in ("id", "name", "alive", "connected", "avatarVersion")},
            "publicTitles": ["Sheriff"] if has_role(player, "sheriff") and game["phase"] != "lobby" else [],
            "revealedRoles": [public_role(role) for role in player_roles(player)] if game["phase"] == "ended" else [],
        }
        for player in game["players"]
    ]


def wolf_action_complete():
    voters = [player for player in alive_players() if has_property(player, "packVoter")]
    return all(player["id"] in game["actions"] for player in voters)


def current_wolf_victim():
    if not wolf_action_complete():
        return None
    target_id, tied = tally_votes(lambda player: has_property(player, "packVoter"))
    return None if tied else player_by_id(target_id)


def witch_needs_action(player):
    return has_role(player, "witch") and player["alive"] and not (
        player.get("witchKillUsed", False) and player.get("witchReviveUsed", False)
    )


def cupid_needs_action(player):
    return (
        has_role(player, "cupid") and player["alive"] and game["round"] == 1 and
        (not game["lovers"] or player["id"] in game["specialActions"])
    )


def thief_needs_action(player):
    return player["alive"] and game["round"] == 1 and player["id"] in game["thiefActors"]


def doppelganger_needs_action(player):
    return player["alive"] and game["round"] == 1 and player["id"] in game["doppelgangerActors"]


def guardian_needs_action(player):
    return player["alive"] and has_role(player, "guardian_angel")


def doctor_needs_action(player):
    return player["alive"] and has_role(player, "doctor")


def necromancer_targets():
    return [
        player for player_id in game["recentlyDeadIds"]
        if (player := player_by_id(player_id)) and not player["alive"]
    ]


def necromancer_needs_action(player):
    return (
        player["alive"] and has_role(player, "necromancer") and
        not player.get("necromancerReviveUsed", False) and bool(necromancer_targets())
    )


def special_action_state(player):
    if game["phase"] != "night_wolves" or not player["alive"]:
        return None
    submitted = game["specialActions"].get(player["id"])
    if witch_needs_action(player):
        victim = current_wolf_victim()
        return {
            "kind": "witch", "submitted": bool(submitted), "selection": submitted,
            "waitingForWolves": not wolf_action_complete(),
            "canRevive": bool(victim) and not player.get("witchReviveUsed", False),
            "canKill": not player.get("witchKillUsed", False),
            "wolfVictim": {"id": victim["id"], "name": victim["name"]} if victim else None,
            "targets": [
                {"id": target["id"], "name": target["name"]}
                for target in alive_players() if target is not player
            ],
        }
    if cupid_needs_action(player):
        return {
            "kind": "cupid", "submitted": bool(submitted), "selection": submitted,
            "targets": [{"id": target["id"], "name": target["name"]} for target in alive_players()],
        }
    if doppelganger_needs_action(player):
        return {
            "kind": "doppelganger", "submitted": bool(submitted), "selection": submitted,
            "targets": [
                {"id": target["id"], "name": target["name"]}
                for target in alive_players() if target is not player and not has_role(target, "doppelganger")
            ],
        }
    if thief_needs_action(player):
        return {
            "kind": "thief", "submitted": bool(submitted), "selection": submitted,
            "targets": [
                {"id": target["id"], "name": target["name"]}
                for target in alive_players() if target is not player
            ],
        }
    if guardian_needs_action(player):
        return {
            "kind": "guardian", "submitted": bool(submitted), "selection": submitted,
            "targets": [{"id": target["id"], "name": target["name"]} for target in alive_players()],
        }
    if doctor_needs_action(player):
        return {
            "kind": "doctor", "submitted": bool(submitted), "selection": submitted,
            "selfSaveUsed": player.get("doctorSelfSaveUsed", False),
            "targets": [
                {"id": target["id"], "name": target["name"]}
                for target in alive_players()
                if target is not player or not player.get("doctorSelfSaveUsed", False)
            ],
        }
    if necromancer_needs_action(player):
        return {
            "kind": "necromancer", "submitted": bool(submitted), "selection": submitted,
            "targets": [{"id": target["id"], "name": target["name"]} for target in necromancer_targets()],
        }
    return None


def available_targets(player):
    if not player["alive"]:
        return []
    if game["phase"] == "night_wolves":
        if has_property(player, "packVoter"):
            pool = [target for target in alive_players() if not has_property(target, "isWolf")]
        elif is_active_seer(player) and player["id"] not in game["actions"]:
            pool = [target for target in alive_players() if target is not player]
        else:
            pool = []
    elif game["phase"] == "day_vote":
        pool = [target for target in alive_players() if target is not player]
    else:
        pool = []
    return [{"id": target["id"], "name": target["name"]} for target in pool]


def player_instruction(player):
    if not player["alive"]:
        return "Je bent uitgeschakeld. Volg het spel stil mee."
    phase = game["phase"]
    messages = {
        "lobby": "Wacht tot de spelleider het spel start.",
        "dawn": "Het dorp wordt wakker. Kijk naar het hostscherm.",
        "day_discussion": "Bespreek wie volgens jou een weerwolf is.",
        "day_vote": "Stem op de speler die het dorp wil verbannen.",
        "day_result": "Bekijk de uitslag op het hostscherm.",
        "ended": "Het spel is afgelopen.",
    }
    if phase == "night_wolves":
        if has_property(player, "packVoter"):
            extra = " De spelleider verwerkt daarnaast je speciale kracht." if any(
                role["id"] in PARTIALLY_AUTOMATED_ROLES for role in player_roles(player)
            ) else ""
            return f"Kies in stilte wie de weerwolven aanvallen. Alle nachtrollen handelen nu tegelijk.{extra}"
        if is_active_seer(player):
            return "Bekijk in stilte één speler. Alle nachtrollen handelen nu tegelijk."
        if thief_needs_action(player):
            return "Kies één speler. Na deze nacht wisselen jullie van hoofdrolkaart."
        if doppelganger_needs_action(player):
            return "Kies één andere speler. Na deze nacht kopieer je diens hoofdrol zonder diens kaart te veranderen."
        if guardian_needs_action(player):
            return "Kies één levende speler om deze nacht te beschermen. Je mag ook jezelf kiezen."
        if doctor_needs_action(player):
            return "Dokter: kies één levende speler om tegen de wolvenaanval te beschermen. Jezelf succesvol redden kan eenmaal per spel."
        if necromancer_needs_action(player):
            return "Breng eventueel één van de meest recent overleden spelers terug, of bewaar je eenmalige kracht."
        guided_roles = [
            DUTCH_ROLES[role["id"]][0] for role in player_roles(player)
            if role["abilityType"] == "active" and role["id"] not in FULLY_AUTOMATED_ROLES
        ]
        if guided_roles:
            return f'Lees de kracht van {" + ".join(guided_roles)} hieronder en volg de instructie van de spelleider.'
        return "Sluit je ogen en wacht rustig af terwijl de nachtrollen tegelijk handelen."
    if phase == "night_seer":
        return "Kies één speler van wie je de rol wilt zien." if has_role(player, "seer") else "Sluit je ogen en wacht rustig af."
    return messages.get(phase, "Wacht op de spelleider.")


def player_state(player):
    own_action = game["actions"].get(player["id"])
    vision = None
    if game["phase"] in ("night_wolves", "night_seer") and is_active_seer(player) and own_action:
        target = player_by_id(own_action)
        if target:
            vision = {"name": target["name"], "isWerewolf": any(
                role["team"] == "werewolf" or role["appearsEvil"] for role in player_roles(target)
            )}
    knows_pack = has_property(player, "isWolf")
    knows_wolves = knows_pack or has_role(player, "minion")
    is_mason = has_role(player, "mason")
    teammates = []
    if knows_wolves or is_mason:
        teammates = [
            {"name": other["name"], "alive": other["alive"]}
            for other in game["players"] if other is not player and
            ((knows_wolves and has_property(other, "isWolf")) or (is_mason and has_role(other, "mason")))
        ]
    private_info = []
    lover = None
    if player.get("roleChangeNotice") and game["phase"] != "lobby":
        private_info.append(player["roleChangeNotice"])
    if has_role(player, "hierophant") and game["phase"] != "lobby":
        evil_count = sum(
            candidate["alive"] and any(role["team"] == "werewolf" for role in player_roles(candidate))
            for candidate in game["players"]
        )
        private_info.append(f"Er leven nog {evil_count} spelers van Team Weerwolf.")
    if has_role(player, "mortician") and game["lastEvent"] and game["lastEvent"].get("type") in ("death", "banishment"):
        cause = "nachtelijke aanval" if game["lastEvent"]["type"] == "death" else "dorpsstemming"
        private_info.append(f'Doodsoorzaak: {cause}.')
    if player["id"] in game["lovers"]:
        partner_id = next((lover_id for lover_id in game["lovers"] if lover_id != player["id"]), None)
        partner = player_by_id(partner_id)
        if partner:
            lover = {"id": partner["id"], "name": partner["name"], "alive": partner["alive"]}
            private_info.append(f'Jouw geliefde is {partner["name"]}. Als één van jullie sterft, sterft de ander mee.')
    return {
        "revision": game["revision"], "phase": game["phase"],
        "phaseLabel": PHASE_LABELS[game["phase"]], "round": game["round"],
        "players": public_players(),
        "self": {
            "id": player["id"], "name": player["name"], "alive": player["alive"],
            "role": None if game["phase"] == "lobby" else player["role"],
            "roleInfo": [] if game["phase"] == "lobby" else [public_role(role) for role in player_roles(player)],
            "resumeCode": player["resumeCode"], "teammates": teammates,
            "teammateLabel": "Weerwolven" if knows_wolves else "Andere vrijmetselaars" if is_mason else None,
            "privateInfo": private_info, "lover": lover,
        },
        "instruction": player_instruction(player), "targets": available_targets(player),
        "selectedTargetId": own_action, "vision": vision, "event": game["lastEvent"],
        "winner": game["winner"], "specialWinners": game["specialWinners"],
        "specialAction": special_action_state(player),
    }


def action_progress():
    phase = game["phase"]
    if phase == "night_wolves":
        eligible = [
            player for player in alive_players()
            if has_property(player, "packVoter") or is_active_seer(player)
        ]
    elif phase == "night_seer":
        eligible = [player for player in alive_players() if is_active_seer(player)]
    elif phase == "day_vote":
        eligible = alive_players()
    else:
        eligible = []
    submitted = sum(player["id"] in game["actions"] for player in eligible)
    total = len(eligible)
    if phase == "night_wolves":
        special_players = [
            player for player in alive_players()
            if witch_needs_action(player) or cupid_needs_action(player) or thief_needs_action(player) or doppelganger_needs_action(player) or
            guardian_needs_action(player) or doctor_needs_action(player) or necromancer_needs_action(player)
        ]
        submitted += sum(player["id"] in game["specialActions"] for player in special_players)
        total += len(special_players)
    return {"submitted": submitted, "total": total}


def action_status():
    """Host-only completion checklist with the choices needed by the narrator."""
    phase = game["phase"]
    if phase == "night_wolves":
        eligible = [
            player for player in alive_players()
            if has_property(player, "packVoter") or is_active_seer(player)
        ]
        statuses = []
        for player in eligible:
            target = player_by_id(game["actions"].get(player["id"]))
            is_wolf = has_property(player, "packVoter")
            detail = None
            if target:
                if is_wolf:
                    detail = f"Kiest {target['name']} als slachtoffer"
                else:
                    appears_evil = any(
                        role["team"] == "werewolf" or role["appearsEvil"]
                        for role in player_roles(target)
                    )
                    detail = f"Bekijkt {target['name']}: {'slecht' if appears_evil else 'goed'}"
            statuses.append({
                "playerId": player["id"], "name": player["name"],
                "ability": "Weerwolfaanval" if is_wolf else "Visioen van de Ziener",
                "submitted": target is not None, "detail": detail,
            })
        statuses.extend({
            "playerId": player["id"], "name": player["name"],
            "ability": "Drank van de Heks" if has_role(player, "witch") else "Geliefden kiezen",
            "submitted": player["id"] in game["specialActions"],
            "detail": special_action_detail(player),
        } for player in alive_players() if witch_needs_action(player) or cupid_needs_action(player))
        statuses.extend({
            "playerId": player["id"], "name": player["name"], "ability": "Rolkaart stelen",
            "submitted": player["id"] in game["specialActions"],
            "detail": special_action_detail(player),
        } for player in alive_players() if thief_needs_action(player))
        statuses.extend({
            "playerId": player["id"], "name": player["name"], "ability": "Rol kopiëren",
            "submitted": player["id"] in game["specialActions"],
            "detail": special_action_detail(player),
        } for player in alive_players() if doppelganger_needs_action(player))
        statuses.extend({
            "playerId": player["id"], "name": player["name"], "ability": "Bescherming",
            "submitted": player["id"] in game["specialActions"],
            "detail": special_action_detail(player),
        } for player in alive_players() if guardian_needs_action(player))
        statuses.extend({
            "playerId": player["id"], "name": player["name"], "ability": "Doktersbescherming",
            "submitted": player["id"] in game["specialActions"],
            "detail": special_action_detail(player),
        } for player in alive_players() if doctor_needs_action(player))
        statuses.extend({
            "playerId": player["id"], "name": player["name"], "ability": "Wederopstanding",
            "submitted": player["id"] in game["specialActions"],
            "detail": special_action_detail(player),
        } for player in alive_players() if necromancer_needs_action(player))
        return statuses
    if phase == "day_vote":
        return [{
            "playerId": player["id"], "name": player["name"], "ability": "Dorpsstem",
            "submitted": player["id"] in game["actions"],
        } for player in alive_players()]
    return []


def special_action_detail(player):
    action = game["specialActions"].get(player["id"])
    if not action:
        return None
    if action["kind"] == "witch":
        if action["choice"] == "pass":
            return "Past deze nacht"
        target = player_by_id(action.get("targetId"))
        verb = "Geneest" if action["choice"] == "revive" else "Vergiftigt"
        return f"{verb} {target['name']}" if target else verb
    if action["kind"] == "cupid":
        names = [player_by_id(target_id)["name"] for target_id in action["targetIds"] if player_by_id(target_id)]
        return f"Koppelt {' en '.join(names)}"
    if action["kind"] == "necromancer" and action["choice"] == "pass":
        return "Bewaart de wederopstanding"
    target = player_by_id(action.get("targetId"))
    if not target:
        return None
    if action["kind"] == "doppelganger":
        copied_role = DUTCH_ROLES[target["role"]][0]
        return f"Kopieert {target['name']}: {copied_role}"
    verbs = {
        "thief": "Steelt de rolkaart van",
        "guardian": "Beschermt",
        "doctor": "Beschermt",
        "necromancer": "Brengt terug:",
    }
    return f"{verbs[action['kind']]} {target['name']}"


def submit_action(player, target_id):
    """Validate and record one player action for the current phase."""
    if not player["alive"]:
        raise ValueError("Je bent uitgeschakeld.")
    if is_active_seer(player) and not has_property(player, "packVoter") and player["id"] in game["actions"]:
        raise ValueError("De ziener kan maar één speler per nacht bekijken.")
    if target_id not in {target["id"] for target in available_targets(player)}:
        raise ValueError("Dit is geen geldige keuze.")
    game["actions"][player["id"]] = target_id
    broadcast()


def submit_special_action(player, payload):
    if game["phase"] != "night_wolves" or not player["alive"]:
        raise ValueError("Deze speciale actie is nu niet beschikbaar.")
    if player["id"] in game["specialActions"]:
        raise ValueError("Je speciale actie is al opgeslagen.")
    if witch_needs_action(player):
        choice = str(payload.get("choice") or "")
        if not wolf_action_complete():
            raise ValueError("Wacht tot de weerwolven hun keuze hebben gemaakt.")
        if choice == "pass":
            action = {"kind": "witch", "choice": "pass"}
        elif choice == "revive":
            victim = current_wolf_victim()
            if not victim or player.get("witchReviveUsed", False):
                raise ValueError("De genezingsdrank kan nu niet worden gebruikt.")
            action = {"kind": "witch", "choice": "revive", "targetId": victim["id"]}
        elif choice == "kill":
            target = player_by_id(payload.get("targetId"))
            if player.get("witchKillUsed", False) or not target or not target["alive"] or target is player:
                raise ValueError("Dit is geen geldig doelwit voor de gifdrank.")
            action = {"kind": "witch", "choice": "kill", "targetId": target["id"]}
        else:
            raise ValueError("Kies genezen, vergiftigen of passen.")
        game["specialActions"][player["id"]] = action
    elif cupid_needs_action(player):
        target_ids = payload.get("targetIds")
        if not isinstance(target_ids, list) or len(target_ids) != 2 or len(set(target_ids)) != 2:
            raise ValueError("Cupido moet precies twee verschillende geliefden kiezen.")
        if not all(player_by_id(target_id) and player_by_id(target_id)["alive"] for target_id in target_ids):
            raise ValueError("Kies twee levende spelers als geliefden.")
        game["lovers"] = list(target_ids)
        game["specialActions"][player["id"]] = {"kind": "cupid", "targetIds": list(target_ids)}
    elif doppelganger_needs_action(player):
        target = player_by_id(payload.get("targetId"))
        if not target or not target["alive"] or target is player or has_role(target, "doppelganger"):
            raise ValueError("Kies één andere levende speler die geen Dubbelganger is.")
        game["specialActions"][player["id"]] = {"kind": "doppelganger", "targetId": target["id"]}
    elif thief_needs_action(player):
        target = player_by_id(payload.get("targetId"))
        if not target or not target["alive"] or target is player:
            raise ValueError("Kies één andere levende speler om een kaart van te stelen.")
        game["specialActions"][player["id"]] = {"kind": "thief", "targetId": target["id"]}
    elif guardian_needs_action(player):
        target = player_by_id(payload.get("targetId"))
        if not target or not target["alive"]:
            raise ValueError("Kies één levende speler om te beschermen.")
        game["specialActions"][player["id"]] = {"kind": "guardian", "targetId": target["id"]}
    elif doctor_needs_action(player):
        target = player_by_id(payload.get("targetId"))
        if not target or not target["alive"]:
            raise ValueError("Kies één levende speler om te beschermen.")
        if target is player and player.get("doctorSelfSaveUsed", False):
            raise ValueError("Je hebt jezelf al eenmaal succesvol beschermd.")
        game["specialActions"][player["id"]] = {"kind": "doctor", "targetId": target["id"]}
    elif necromancer_needs_action(player):
        choice = str(payload.get("choice") or "")
        if choice == "pass":
            game["specialActions"][player["id"]] = {"kind": "necromancer", "choice": "pass"}
        elif choice == "revive":
            target = player_by_id(payload.get("targetId"))
            if target not in necromancer_targets():
                raise ValueError("Kies een speler uit de meest recente sterfgebeurtenis.")
            game["specialActions"][player["id"]] = {
                "kind": "necromancer", "choice": "revive", "targetId": target["id"],
            }
        else:
            raise ValueError("Kies een overleden speler of bewaar je kracht.")
    else:
        raise ValueError("Je hebt nu geen speciale actie.")
    broadcast()


def require_all_actions():
    """Do not silently skip a phase while eligible players still need to act."""
    progress = action_progress()
    missing = progress["total"] - progress["submitted"]
    if missing:
        label = "actie" if missing == 1 else "acties"
        raise ValueError(f"Wacht nog op {missing} {label} voordat je verdergaat.")


def narrator_guide():
    """Private phase instructions for a controller who does not know every role."""
    phase = game["phase"]
    if phase == "lobby":
        return {
            "title": "Voor het spel",
            "intro": "Laat iedereen via de spelerlink verbinden. Kies daarna exact één hoofdrol per speler.",
            "steps": [],
        }
    if phase == "ended":
        return {
            "title": "Einde van het spel",
            "intro": "Lees de winnaar voor. Alle rollen zijn nu zichtbaar; je kunt dezelfde spelers verbonden houden voor een nieuw spel.",
            "steps": [],
        }

    if phase == "night_wolves":
        steps = [{
            "title": "Iedereen gaat slapen",
            "text": "Zeg: ‘Iedereen sluit de ogen en kijkt alleen op de eigen gsm.’ Automatische rollen handelen tegelijk en hoeven niet hardop één voor één wakker gemaakt te worden.",
            "mode": "say",
        }]
        assigned = {
            role["id"]: [player["name"] for player in alive_players() if has_role(player, role["id"])]
            for role in ROLES
        }
        for role_id in NIGHT_GUIDE_ORDER:
            names = (
                [player["name"] for player in alive_players() if has_property(player, "packVoter")]
                if role_id == "werewolf"
                else [player["name"] for player in alive_players() if is_active_seer(player)]
                if role_id == "seer"
                else assigned.get(role_id) or []
            )
            if not names:
                continue
            role = ROLE_MAP[role_id]
            if role_id == "cupid" and game["round"] != 1:
                continue
            if role_id == "thief" and not any(player["id"] in game["thiefActors"] for player in alive_players()):
                continue
            if role_id == "doppelganger" and not any(
                player["id"] in game["doppelgangerActors"] for player in alive_players()
            ):
                continue
            if role_id == "witch" and not any(witch_needs_action(player) for player in alive_players()):
                continue
            if role_id == "necromancer" and not any(necromancer_needs_action(player) for player in alive_players()):
                continue
            automatic = role_id in FULLY_AUTOMATED_ROLES
            description = DUTCH_ROLES[role_id][1]
            if role_id == "witch":
                description += " De gsm wacht automatisch tot de gezamenlijke wolvenkeuze bekend is."
            if automatic:
                instruction = f"Controleer alleen de actielijst; {', '.join(names)} handelt via de eigen gsm. {description}"
            else:
                instruction = f"Maak {', '.join(names)} stil wakker en verwerk deze kracht handmatig: {description}"
            steps.append({
                "title": "Weerwolven" if role_id == "werewolf" else DUTCH_ROLES[role_id][0],
                "text": instruction,
                "mode": "automatic" if automatic else "manual",
            })
        steps.append({
            "title": "Nacht afronden",
            "text": "Wacht tot iedere automatische actie een groen vinkje heeft en alle handmatige krachten zijn verwerkt. Klik daarna pas op ‘Rond de nacht af’.",
            "mode": "say",
        })
        return {
            "title": "Vertellersvolgorde voor deze nacht",
            "intro": "Deze lijst bevat alleen rollen die momenteel levend in dit spel zitten en zet afhankelijke acties, zoals de Heks na de wolven, in de juiste volgorde.",
            "steps": steps,
        }

    phase_text = {
        "dawn": ("Het dorp wordt wakker", "Lees de nachtuitkomst voor. Gebruik de vertellersamenvatting hieronder om te controleren wat er precies gebeurde."),
        "day_discussion": ("Bespreking begeleiden", "Laat het dorp overleggen. Geef geen geheime rol- of doelinformatie prijs."),
        "day_vote": ("Stemming begeleiden", "Laat iedere levende speler op de eigen gsm stemmen. De Sheriff-stem wordt automatisch dubbel geteld."),
        "day_result": ("Stemresultaat verwerken", "Lees de uitslag voor en verwerk eventuele handmatige reactie- of doodskrachten voordat de volgende nacht begint."),
    }
    title, intro = phase_text.get(phase, (PHASE_LABELS[phase], "Volg de fase op het scherm."))
    steps = []
    for role_id in DAY_GUIDE_ROLES.get(phase, ()):
        names = [player["name"] for player in alive_players() if has_role(player, role_id)]
        if not names:
            continue
        automatic = role_id in FULLY_AUTOMATED_ROLES
        steps.append({
            "title": DUTCH_ROLES[role_id][0],
            "text": f"{', '.join(names)}: {DUTCH_ROLES[role_id][1]}",
            "mode": "automatic" if automatic else "manual",
        })
    return {"title": title, "intro": intro, "steps": steps}


def host_state():
    return {
        "revision": game["revision"], "phase": game["phase"],
        "phaseLabel": PHASE_LABELS[game["phase"]], "round": game["round"],
        "players": [{
            "id": player["id"], "name": player["name"], "alive": player["alive"],
            "connected": player["connected"], "avatarVersion": player["avatarVersion"],
            "roles": [] if game["phase"] == "lobby" else [public_role(role) for role in player_roles(player)],
        } for player in game["players"]],
        "actionProgress": action_progress(), "actionStatus": action_status(), "event": game["lastEvent"],
        "narratorLog": game["narratorLog"],
        "narratorGuide": narrator_guide(),
        "winner": game["winner"], "specialWinners": game["specialWinners"],
        "dualRoleMode": game["dualRoleMode"],
    }


def display_state():
    return {
        "revision": game["revision"], "phase": game["phase"],
        "phaseLabel": PHASE_LABELS[game["phase"]], "round": game["round"],
        "players": public_players(), "event": game["lastEvent"], "winner": game["winner"],
        "specialWinners": game["specialWinners"],
    }


def state_for(client):
    if client["kind"] == "host":
        return host_state()
    if client["kind"] == "display":
        return display_state()
    return player_state(client["player"])


def broadcast():
    game["revision"] += 1
    for client in tuple(clients):
        client["queue"].put(state_for(client))


def set_phase(phase, event=None):
    game["phase"] = phase
    game["actions"].clear()
    game["specialActions"].clear()
    game["lastEvent"] = event
    broadcast()


def tally_votes(voter_filter=lambda _player: True):
    counts = Counter()
    for voter_id, target_id in game["actions"].items():
        voter = player_by_id(voter_id)
        if voter and voter["alive"] and voter_filter(voter):
            weight = 2 if game["phase"] == "day_vote" and has_role(voter, "sheriff") else 1
            counts[target_id] += weight
    if not counts:
        return None, False
    highest = max(counts.values())
    leaders = [target_id for target_id, count in counts.items() if count == highest]
    return (leaders[0] if len(leaders) == 1 else None), len(leaders) > 1


def finish_if_needed():
    wolves = sum(
        any(role["isWolf"] and role["team"] == "werewolf" for role in player_roles(player))
        for player in alive_players()
    )
    villagers = len(alive_players()) - wolves
    winner = "village" if wolves == 0 else "werewolves" if wolves >= villagers else None
    if not winner:
        return False
    game["winner"] = winner
    set_phase("ended", {"type": "victory", "message": "Het dorp wint!" if winner == "village" else "De weerwolven winnen!"})
    return True


def eliminate_with_lovers(initial_players):
    """Eliminate targets and cascade the permanent Lovers bond."""
    eliminated = []
    pending = [player for player in initial_players if player and player["alive"]]
    while pending:
        player = pending.pop(0)
        if not player["alive"]:
            continue
        player["alive"] = False
        eliminated.append(player)
        if player["id"] in game["lovers"]:
            partner_id = next((lover_id for lover_id in game["lovers"] if lover_id != player["id"]), None)
            partner = player_by_id(partner_id)
            if partner and partner["alive"]:
                pending.append(partner)
    if eliminated:
        game["recentlyDeadIds"] = [player["id"] for player in eliminated]
    return eliminated


def advance_game():
    phase = game["phase"]
    if phase == "night_wolves":
        require_all_actions()
        target_id, tied = tally_votes(lambda player: has_property(player, "packVoter"))
        wolf_victim = player_by_id(None if tied else target_id)
        night_deaths = []
        saved = False
        narrator_log = []
        if tied:
            narrator_log.append("De weerwolven stemden gelijk: er was geen gezamenlijk slachtoffer.")
        elif wolf_victim:
            narrator_log.append(f"De weerwolven vielen {wolf_victim['name']} aan.")
        for player in alive_players():
            if is_active_seer(player) and player["id"] in game["actions"]:
                target = player_by_id(game["actions"][player["id"]])
                appears_evil = target and any(
                    role["team"] == "werewolf" or role["appearsEvil"] for role in player_roles(target)
                )
                if target:
                    narrator_log.append(
                        f"{player['name']} (Ziener) bekeek {target['name']}: "
                        f"{'slecht' if appears_evil else 'goed'}."
                    )
        guardian_protected_ids = {
            action.get("targetId") for action in game["specialActions"].values()
            if action.get("kind") == "guardian"
        }
        doctor_protected_ids = {
            action.get("targetId") for action in game["specialActions"].values()
            if action.get("kind") == "doctor"
        }
        protected_ids = guardian_protected_ids | doctor_protected_ids
        for player_id, action in game["specialActions"].items():
            actor = player_by_id(player_id)
            if actor and action.get("kind") in ("guardian", "doctor", "necromancer", "cupid", "thief", "doppelganger"):
                narrator_log.append(f"{actor['name']}: {special_action_detail(actor)}.")
        for player_id, action in list(game["specialActions"].items()):
            witch = player_by_id(player_id)
            if not witch or action.get("kind") != "witch":
                continue
            narrator_log.append(f"{witch['name']} (Heks): {special_action_detail(witch)}.")
            if action["choice"] == "revive" and wolf_victim and action.get("targetId") == wolf_victim["id"]:
                saved = True
                witch["witchReviveUsed"] = True
            elif action["choice"] == "kill":
                target = player_by_id(action.get("targetId"))
                if target and target["alive"]:
                    night_deaths.append(target)
                witch["witchKillUsed"] = True
        revived = []
        for player_id, action in list(game["specialActions"].items()):
            necromancer = player_by_id(player_id)
            if not necromancer or action.get("kind") != "necromancer" or action.get("choice") != "revive":
                continue
            target = player_by_id(action.get("targetId"))
            if target and not target["alive"] and target["id"] in game["recentlyDeadIds"]:
                target["alive"] = True
                necromancer["necromancerReviveUsed"] = True
                revived.append(target)
                game["recentlyDeadIds"] = [
                    player_id for player_id in game["recentlyDeadIds"] if player_id != target["id"]
                ]
        if wolf_victim and not saved and wolf_victim["id"] not in protected_ids:
            night_deaths.insert(0, wolf_victim)
        elif wolf_victim and wolf_victim["id"] in protected_ids:
            protectors = []
            if wolf_victim["id"] in guardian_protected_ids:
                protectors.append("de Beschermengel")
            if wolf_victim["id"] in doctor_protected_ids:
                protectors.append("de Dokter")
            protector_text = " en ".join(protectors)
            protector_text = protector_text[0].upper() + protector_text[1:]
            narrator_log.append(f"{protector_text} blokkeerde de aanval op {wolf_victim['name']}.")
            for player_id, action in game["specialActions"].items():
                doctor = player_by_id(player_id)
                if (
                    doctor and action.get("kind") == "doctor" and action.get("targetId") == wolf_victim["id"] and
                    doctor is wolf_victim
                ):
                    doctor["doctorSelfSaveUsed"] = True
        elif wolf_victim and saved:
            narrator_log.append(f"De Heks redde {wolf_victim['name']} van de wolvenaanval.")
        eliminated = eliminate_with_lovers(night_deaths)
        for player_id, action in list(game["specialActions"].items()):
            doppelganger = player_by_id(player_id)
            target = player_by_id(action.get("targetId"))
            if not doppelganger or not target or action.get("kind") != "doppelganger":
                continue
            copied_role = target["role"]
            if doppelganger["role"] == "doppelganger":
                doppelganger["role"] = copied_role
            elif doppelganger["secondaryRole"] == "doppelganger":
                doppelganger["secondaryRole"] = copied_role
        for player_id, action in list(game["specialActions"].items()):
            thief = player_by_id(player_id)
            target = player_by_id(action.get("targetId"))
            if thief and target and action.get("kind") == "thief":
                thief["role"], target["role"] = target["role"], thief["role"]
                for resource in (
                    "witchKillUsed", "witchReviveUsed", "doctorSelfSaveUsed", "necromancerReviveUsed",
                ):
                    thief[resource], target[resource] = target.get(resource, False), thief.get(resource, False)
                thief["roleChangeNotice"] = (
                    f"Je hebt de rolkaart van {target['name']} gestolen. "
                    f"Je nieuwe rol is {DUTCH_ROLES[thief['role']][0]}."
                )
                target["roleChangeNotice"] = (
                    "Je rolkaart is gestolen. Je bent nu de Dief en kunt niet opnieuw stelen."
                )
        if revived:
            narrator_log.append(f"Teruggekeerd: {', '.join(player['name'] for player in revived)}.")
        if eliminated:
            narrator_log.append(f"Overleden: {', '.join(player['name'] for player in eliminated)}.")
        else:
            narrator_log.append("Niemand is deze nacht overleden.")
        game["narratorLog"] = narrator_log
        if eliminated:
            names = ", ".join(player["name"] for player in eliminated)
            set_phase("dawn", {
                "type": "death", "playerId": eliminated[0]["id"],
                "playerIds": [player["id"] for player in eliminated],
                "message": f"{names} heeft de nacht niet overleefd." if len(eliminated) == 1 else f"{names} hebben de nacht niet overleefd.",
            })
        else:
            set_phase("dawn", {"type": "safe_night", "message": "Iedereen heeft de nacht overleefd."})
        if not finish_if_needed():
            broadcast()
    elif phase == "night_seer":
        require_all_actions()
        victim = player_by_id(game["pendingNightVictimId"])
        game["pendingNightVictimId"] = None
        if victim and victim["alive"]:
            eliminate_with_lovers([victim])
            set_phase("dawn", {"type": "death", "playerId": victim["id"], "message": f'{victim["name"]} heeft de nacht niet overleefd.'})
        else:
            set_phase("dawn", {"type": "safe_night", "message": "Iedereen heeft de nacht overleefd."})
        if not finish_if_needed():
            broadcast()
    elif phase == "dawn":
        set_phase("day_discussion")
    elif phase == "day_discussion":
        set_phase("day_vote")
    elif phase == "day_vote":
        require_all_actions()
        target_id, tied = tally_votes()
        victim = player_by_id(target_id)
        if victim and victim["alive"]:
            eliminated = eliminate_with_lovers([victim])
            for role_id in ("fool", "tanner"):
                if has_role(victim, role_id) and not any(winner["playerId"] == victim["id"] for winner in game["specialWinners"]):
                    game["specialWinners"].append({
                        "playerId": victim["id"], "name": victim["name"], "role": role_id,
                    })
            lover = next((player for player in eliminated if player is not victim), None)
            message = f'{victim["name"]} is door het dorp verbannen.'
            if lover:
                message += f' {lover["name"]} stierf van verdriet.'
            set_phase("day_result", {
                "type": "banishment", "playerId": victim["id"],
                "playerIds": [player["id"] for player in eliminated],
                "role": victim["role"], "message": message,
            })
        else:
            message = "De stemming eindigt gelijk. Niemand wordt verbannen." if tied else "Er zijn geen geldige stemmen. Niemand wordt verbannen."
            set_phase("day_result", {"type": "tie", "message": message})
        if not finish_if_needed():
            broadcast()
    elif phase == "day_result":
        game["round"] += 1
        set_phase("night_wolves")
    else:
        raise ValueError("This phase cannot be advanced.")


def pair_roles(role_ids):
    cards = list(role_ids)
    random.shuffle(cards)

    def search(remaining, pairs):
        if not remaining:
            return pairs
        first, rest = remaining[0], remaining[1:]
        indexes = list(range(len(rest)))
        random.shuffle(indexes)
        for index in indexes:
            second = rest[index]
            if roles_compatible(first, second):
                result = search(rest[:index] + rest[index + 1:], pairs + [[first, second]])
                if result:
                    return result
        return None

    result = search(cards, [])
    if not result:
        raise ValueError("No complete compatible assignment exists for this role pool. Adjust at least one selected role.")
    return [sorted(pair, key=lambda role_id: ROLE_MAP[role_id]["team"] == "additional") for pair in result]


def start_game(werewolf_count=None, role_counts=None, dual=False):
    if game["phase"] != "lobby":
        raise ValueError("Het spel is al gestart.")
    player_count = len(game["players"])
    if player_count < 4:
        raise ValueError("At least 4 players are required.")
    selected = []
    if isinstance(role_counts, dict):
        unavailable = []
        for role in ROLES:
            try:
                requested_count = int(role_counts.get(role["id"], 0))
            except (TypeError, ValueError):
                requested_count = 0
            if role["id"] not in FULLY_AUTOMATED_ROLES and requested_count > 0:
                unavailable.append(DUTCH_ROLES[role["id"]][0])
        if unavailable:
            raise ValueError(f"Nog niet volledig geïmplementeerde rollen kunnen niet worden gekozen: {', '.join(unavailable)}.")
        for role in ROLES:
            if role["team"] == "additional" and not dual:
                continue
            try:
                count = max(0, min(20, int(role_counts.get(role["id"], 0))))
            except (TypeError, ValueError):
                count = 0
            selected.extend([role["id"]] * count)
    if not selected:
        selected = automatic_role_ids(player_count, werewolf_count, dual)
    expected = player_count * (2 if dual else 1)
    if len(selected) != expected:
        raise ValueError(f"Choose exactly {expected} roles; currently {len(selected)} are selected.")
    if "cupid" in selected and player_count < 6:
        raise ValueError("Cupido kan alleen worden gebruikt met minstens 6 spelers.")
    if selected.count("cupid") > 1:
        raise ValueError("Er kan maar één Cupido in een spel zitten.")
    if selected.count("thief") > 1:
        raise ValueError("Er kan maar één Dief in een spel zitten.")
    if not any(ROLE_MAP[role_id]["isWolf"] and ROLE_MAP[role_id]["team"] == "werewolf" for role_id in selected):
        raise ValueError("Choose at least one Werewolf role that belongs to the Werewolf team.")
    for role in ROLES:
        count = selected.count(role["id"])
        if 0 < count < role["minimum"]:
            role_name = DUTCH_ROLES[role["id"]][0]
            raise ValueError(f'{role_name} vereist minstens {role["minimum"]} exemplaren.')
    assignments = pair_roles(selected) if dual else [[role_id] for role_id in selected]
    random.shuffle(assignments)
    wolf_players = sum(
        any(ROLE_MAP[role_id]["isWolf"] and ROLE_MAP[role_id]["team"] == "werewolf" for role_id in assignment)
        for assignment in assignments
    )
    if wolf_players >= player_count - wolf_players:
        raise ValueError("The game must start with more non-Werewolves than Werewolves.")
    for player, assignment in zip(game["players"], assignments):
        player["role"] = assignment[0]
        player["secondaryRole"] = assignment[1] if len(assignment) > 1 else None
        player["alive"] = True
        player["witchKillUsed"] = False
        player["witchReviveUsed"] = False
        player["doctorSelfSaveUsed"] = False
        player["necromancerReviveUsed"] = False
        player["roleChangeNotice"] = None
    game.update({"dualRoleMode": dual, "round": 1, "winner": None, "pendingNightVictimId": None})
    game["seerWasAssigned"] = any("seer" in assignment for assignment in assignments)
    game["specialWinners"] = []
    game["specialActions"] = {}
    game["lovers"] = []
    game["recentlyDeadIds"] = []
    game["thiefActors"] = [
        player["id"] for player, assignment in zip(game["players"], assignments) if "thief" in assignment
    ]
    game["doppelgangerActors"] = [
        player["id"] for player, assignment in zip(game["players"], assignments) if "doppelganger" in assignment
    ]
    set_phase("night_wolves")


def prepare_rematch():
    """Return to the lobby while preserving connected player sessions."""
    global game
    if game["phase"] != "ended":
        raise ValueError("Een nieuw spel met dezelfde spelers kan pas na het einde.")
    players = game["players"]
    game = new_game()
    game["players"] = players
    for player in players:
        player["role"] = None
        player["secondaryRole"] = None
        player["alive"] = True
        player["witchKillUsed"] = False
        player["witchReviveUsed"] = False
        player["doctorSelfSaveUsed"] = False
        player["necromancerReviveUsed"] = False
        player["roleChangeNotice"] = None
    broadcast()


def process_avatar(data_url):
    """Create a centered square JPEG. Returns None if Pillow/data is unavailable."""
    if not data_url or not isinstance(data_url, str) or not data_url.startswith("data:image/"):
        return None
    try:
        from PIL import Image, ImageOps
        Image.MAX_IMAGE_PIXELS = 20_000_000
        _, encoded = data_url.split(",", 1)
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > 2_750_000:
            return None
        image = Image.open(io.BytesIO(raw))
        image = ImageOps.exif_transpose(image).convert("RGB")
        image = ImageOps.fit(image, (256, 256), method=Image.Resampling.LANCZOS, centering=(0.5, 0.42))
        output = io.BytesIO()
        image.save(output, "JPEG", quality=82, optimize=True)
        return output.getvalue()
    except Exception:
        return None


def qr_svg(value):
    try:
        import qrcode
        import qrcode.image.svg
        image = qrcode.make(value, image_factory=qrcode.image.svg.SvgPathImage, border=2)
        output = io.BytesIO()
        image.save(output)
        return output.getvalue().decode("utf-8")
    except ImportError:
        escaped = value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90"><rect width="100%" height="100%" fill="white"/><text x="10" y="45" font-size="12">{escaped}</text></svg>'


STATIC_FILES = {
    "/": "player.html", "/host": "host.html", "/display": "display.html",
    "/styles.css": "styles.css", "/player.js": "player.js",
    "/avatar.js": "avatar.js",
    "/python-player.js": "python-player.js",
    "/python-host.js": "python-host.js", "/python-display.js": "python-display.js",
    "/python-ui.css": "python-ui.css",
    "/host.js": "host.js", "/display.js": "display.js",
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print(f'{self.client_address[0]} - {fmt % args}')

    def send_bytes(self, status, content, content_type, cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(content)

    def send_json(self, status, value):
        self.send_bytes(status, json.dumps(value, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def read_json(self, maximum=16384):
        length = int(self.headers.get("Content-Length", "0"))
        if length < 0 or length > maximum:
            raise ValueError("Request body is too large.")
        if not length:
            return {}
        try:
            return json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise ValueError("Invalid JSON body.")

    def parsed(self):
        url = urlparse(self.path)
        return url, {key: values[-1] for key, values in parse_qs(url.query).items()}

    def require_host(self, query):
        if query.get("key") != HOST_KEY:
            raise ValueError("Invalid host key.")

    def require_player(self, query):
        player = player_by_token(query.get("token"))
        if not player:
            raise ValueError("Player session not found.")
        return player

    def do_GET(self):
        url, query = self.parsed()
        try:
            if url.path in STATIC_FILES:
                path = PUBLIC_DIR / STATIC_FILES[url.path]
                content = path.read_bytes()
                if url.path == "/":
                    content = content.replace(
                        b'<script src="/player.js" defer></script>',
                        b'<link rel="stylesheet" href="/python-ui.css" />\n    <script src="/player.js" defer></script>\n    <script src="/python-player.js" defer></script>',
                    )
                elif url.path == "/host":
                    content = content.replace(
                        b'<script src="/host.js" defer></script>',
                        b'<link rel="stylesheet" href="/python-ui.css" />\n    <script src="/host.js" defer></script>\n    <script src="/python-host.js" defer></script>',
                    )
                elif url.path == "/display":
                    content = content.replace(
                        b'<script src="/display.js" defer></script>',
                        b'<link rel="stylesheet" href="/python-ui.css" />\n    <script src="/display.js" defer></script>\n    <script src="/python-display.js" defer></script>',
                    )
                content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
                if content_type.startswith("text/") or content_type == "application/javascript":
                    content_type += "; charset=utf-8"
                return self.send_bytes(200, content, content_type, "no-cache")
            with game_lock:
                if url.path == "/api/health":
                    return self.send_json(200, {"ok": True, "pythonMode": True})
                if url.path == "/api/roles":
                    return self.send_json(200, {"roles": [public_role(role) for role in selectable_roles()]})
                if url.path.startswith("/api/avatar/"):
                    player = player_by_id(url.path[len("/api/avatar/"):])
                    if not player or not player["avatar"]:
                        return self.send_json(404, {"error": "Avatar not found."})
                    return self.send_bytes(200, player["avatar"], "image/jpeg", "public, max-age=31536000, immutable")
                if url.path == "/api/state":
                    return self.send_json(200, player_state(self.require_player(query)))
                if url.path == "/api/host/state":
                    self.require_host(query)
                    return self.send_json(200, host_state())
                if url.path == "/api/display/config":
                    loopback = self.client_address[0] in ("127.0.0.1", "::1")
                    if not loopback and query.get("key") != HOST_KEY:
                        return self.send_json(403, {"error": "The private display configuration is available only on the server laptop."})
                    origin = PUBLIC_URL or f'http://{self.headers.get("Host", f"localhost:{PORT}")}'
                    host_url = f"{origin}/host?key={quote(HOST_KEY)}"
                    return self.send_json(200, {
                        "interfaceName": "PUBLIC_URL" if PUBLIC_URL else "request", "kind": "configured",
                        "playerUrl": origin, "hostUrl": host_url,
                        "playerQr": qr_svg(origin), "hostQr": qr_svg(host_url),
                    })
            if url.path == "/api/events":
                return self.serve_events(query)
            return self.send_json(404, {"error": "Not found."})
        except (ValueError, KeyError) as error:
            self.send_json(400, {"error": str(error)})
        except (BrokenPipeError, ConnectionResetError):
            pass

    def serve_events(self, query):
        with game_lock:
            if "key" in query:
                self.require_host(query)
                client = {"kind": "host", "player": None, "queue": queue.Queue()}
            elif query.get("display") == "1":
                client = {"kind": "display", "player": None, "queue": queue.Queue()}
            else:
                player = self.require_player(query)
                client = {"kind": "player", "player": player, "queue": queue.Queue()}
                player["connected"] = True
            clients.add(_Client(client))
            wrapper = next(item for item in clients if item.data is client)
            initial = state_for(client)
            broadcast()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        try:
            self.write_event(initial)
            while True:
                try:
                    state = client["queue"].get(timeout=15)
                    self.write_event(state)
                except queue.Empty:
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with game_lock:
                clients.discard(wrapper)
                player = client["player"]
                if player:
                    player["connected"] = any(item.data["player"] is player for item in clients)
                    broadcast()

    def write_event(self, state):
        payload = json.dumps(state, ensure_ascii=False, separators=(",", ":"))
        self.wfile.write(f"event: state\ndata: {payload}\n\n".encode())
        self.wfile.flush()

    def do_POST(self):
        global game
        url, query = self.parsed()
        try:
            maximum = 2_750_000 if url.path == "/api/join" else 16_384
            body = self.read_json(maximum)
            with game_lock:
                if url.path == "/api/join":
                    if game["phase"] != "lobby":
                        return self.send_json(409, {"error": "Het spel is al gestart."})
                    name = str(body.get("name") or "").strip()[:24]
                    if not name:
                        return self.send_json(400, {"error": "Vul een naam in."})
                    if any(player["name"].casefold() == name.casefold() for player in game["players"]):
                        return self.send_json(409, {"error": "Die naam is al in gebruik."})
                    avatar = process_avatar(body.get("avatarDataUrl"))
                    resume_code = ""
                    while not resume_code or any(player["resumeCode"] == resume_code for player in game["players"]):
                        resume_code = str(secrets.randbelow(900000) + 100000)
                    player = {
                        "id": token(6), "token": token(), "resumeCode": resume_code, "name": name,
                        "role": None, "secondaryRole": None, "alive": True, "connected": False,
                        "avatar": avatar, "avatarVersion": token(4) if avatar else None,
                    }
                    game["players"].append(player)
                    response = {"token": player["token"], "resumeCode": resume_code, "avatarCropMode": "center" if avatar else None, "state": player_state(player)}
                    broadcast()
                    return self.send_json(201, response)
                if url.path == "/api/resume":
                    name = str(body.get("name") or "").strip().casefold()
                    code = re.sub(r"\D", "", str(body.get("resumeCode") or ""))
                    player = next((item for item in game["players"] if item["name"].casefold() == name and item["resumeCode"] == code), None)
                    if not player:
                        return self.send_json(404, {"error": "Naam of herstelcode klopt niet."})
                    return self.send_json(200, {"token": player["token"], "resumeCode": code, "state": player_state(player)})
                if url.path == "/api/action":
                    player = self.require_player(query)
                    submit_action(player, body.get("targetId"))
                    return self.send_json(200, {"ok": True})
                if url.path == "/api/special-action":
                    player = self.require_player(query)
                    submit_special_action(player, body)
                    return self.send_json(200, {"ok": True})
                if url.path == "/api/host/start":
                    self.require_host(query)
                    start_game(body.get("werewolfCount"), body.get("roleCounts"), bool(body.get("dualRoleMode")))
                    return self.send_json(200, {"ok": True})
                if url.path == "/api/host/advance":
                    self.require_host(query)
                    advance_game()
                    return self.send_json(200, {"ok": True})
                if url.path == "/api/host/rematch":
                    self.require_host(query)
                    prepare_rematch()
                    return self.send_json(200, {"ok": True})
                if url.path == "/api/host/reset":
                    self.require_host(query)
                    for client in tuple(clients):
                        if client["kind"] == "player":
                            client["queue"].put({"sessionExpired": True})
                    game = new_game()
                    broadcast()
                    return self.send_json(200, {"ok": True})
            return self.send_json(404, {"error": "Not found."})
        except (ValueError, KeyError) as error:
            self.send_json(400, {"error": str(error)})
        except (BrokenPipeError, ConnectionResetError):
            pass


class _Client:
    """Identity-hashable wrapper for an SSE client dictionary."""
    def __init__(self, data):
        self.data = data

    def __getitem__(self, key):
        return self.data[key]


def lan_address():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def main():
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    server.daemon_threads = True
    address = PUBLIC_URL or f"http://{lan_address()}:{PORT}"
    print("LAN Werewolves Python server is running.\n")
    print(f"Players:         {address}")
    print(f"Laptop display:  {address}/display?key={HOST_KEY}")
    print(f"Host controller: {address}/host?key={HOST_KEY}")
    print("\nListening on all interfaces. Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
