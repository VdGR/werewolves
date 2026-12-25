import unittest
from unittest import mock

import python_server as server


class PythonGameTests(unittest.TestCase):
    def setUp(self):
        server.game = server.new_game()
        server.clients.clear()

    def add_players(self, count):
        players = []
        for index in range(count):
            player = {
                "id": f"p{index}", "token": f"t{index}", "resumeCode": f"{100000 + index}",
                "name": f"Player {index}", "role": None, "secondaryRole": None,
                "alive": True, "connected": False, "avatar": None, "avatarVersion": None,
            }
            server.game["players"].append(player)
            players.append(player)
        return players

    def players_with(self, role_id):
        return [player for player in server.game["players"] if server.has_role(player, role_id)]

    def test_role_catalogue_and_compatibility(self):
        self.assertEqual(len(server.ROLES), 49)
        self.assertTrue(server.roles_compatible("seer", "doctor"))
        self.assertFalse(server.roles_compatible("thief", "doctor"))
        self.assertFalse(server.roles_compatible("thief", "necromancer"))
        self.assertFalse(server.roles_compatible("seer", "aura_seer"))
        self.assertFalse(server.roles_compatible("villager", "werewolf"))
        self.assertEqual(len(server.DUTCH_ROLES), 49)
        self.assertEqual(server.public_role(server.ROLE_MAP["werewolf"])["name"], "Weerwolf")
        self.assertNotEqual(
            server.public_role(server.ROLE_MAP["witch"])["description"],
            server.ROLE_MAP["witch"]["description"],
        )

    def test_every_role_has_an_explicit_implementation_status(self):
        statuses = {role["id"]: server.public_role(role)["implementation"] for role in server.ROLES}
        self.assertEqual(len(statuses), 49)
        self.assertFalse(set(statuses.values()) - {"automatic", "partial", "host"})
        self.assertEqual(
            set(statuses),
            server.FULLY_AUTOMATED_ROLES | server.PARTIALLY_AUTOMATED_ROLES |
            {role_id for role_id, status in statuses.items() if status == "host"},
        )

    def test_every_role_card_renders_safely_in_every_phase(self):
        phases = ("lobby", "night_wolves", "dawn", "day_discussion", "day_vote", "day_result", "ended")
        for role in server.ROLES:
            with self.subTest(role=role["id"]):
                server.game = server.new_game()
                players = self.add_players(6)
                players[0]["role"] = role["id"]
                players[1]["role"] = "werewolf" if role["id"] != "werewolf" else "villager"
                for player in players[2:]:
                    player["role"] = "villager"
                server.game["seerWasAssigned"] = role["id"] == "seer"
                for phase in phases:
                    server.game["phase"] = phase
                    state = server.player_state(players[0])
                    self.assertEqual(state["phase"], phase)
                    if phase == "lobby":
                        self.assertEqual(state["self"]["roleInfo"], [])
                    else:
                        self.assertEqual(state["self"]["roleInfo"][0]["id"], role["id"])

    def test_all_role_compatibility_results_are_symmetric(self):
        for first in server.ROLES:
            for second in server.ROLES:
                self.assertEqual(
                    server.roles_compatible(first["id"], second["id"]),
                    server.roles_compatible(second["id"], first["id"]),
                    f'{first["id"]} / {second["id"]}',
                )

    def test_every_pack_voter_receives_the_pack_action(self):
        pack_roles = [role for role in server.ROLES if role["packVoter"]]
        self.assertGreater(len(pack_roles), 1)
        for role in pack_roles:
            with self.subTest(role=role["id"]):
                server.game = server.new_game()
                players = self.add_players(4)
                players[0]["role"] = role["id"]
                for player in players[1:]:
                    player["role"] = "villager"
                server.game["phase"] = "night_wolves"
                targets = server.available_targets(players[0])
                self.assertEqual(len(targets), 3)
                server.submit_action(players[0], targets[0]["id"])
                self.assertTrue(server.action_status()[0]["submitted"])

    def test_only_true_wolves_count_toward_parity(self):
        for role in server.ROLES:
            with self.subTest(role=role["id"]):
                server.game = server.new_game()
                players = self.add_players(3)
                players[0]["role"] = role["id"]
                players[1]["role"] = "villager"
                players[2]["role"] = "villager"
                expected_wolf = role["isWolf"] and role["team"] == "werewolf"
                actual_wolves = sum(
                    any(definition["isWolf"] and definition["team"] == "werewolf" for definition in server.player_roles(player))
                    for player in server.alive_players()
                )
                self.assertEqual(actual_wolves, int(expected_wolf))

    def test_default_game_assigns_working_wolves_and_seer(self):
        self.add_players(6)
        server.start_game()
        self.assertEqual(len(self.players_with("werewolf")), 2)
        self.assertEqual(len(self.players_with("seer")), 1)
        self.assertEqual(len(self.players_with("villager")), 0)
        self.assertEqual(
            {player["role"] for player in server.game["players"]},
            {"werewolf", "seer", "cupid", "doctor", "guardian_angel"},
        )
        self.assertEqual(server.game["phase"], "night_wolves")
        for wolf in self.players_with("werewolf"):
            self.assertEqual(len(server.available_targets(wolf)), 4)
        self.assertEqual(len(server.available_targets(self.players_with("seer")[0])), 5)

    def test_host_cannot_skip_werewolf_or_seer_actions(self):
        self.add_players(4)
        server.start_game(role_counts={"werewolf": 1, "seer": 1, "villager": 2})
        self.assertEqual(server.action_progress(), {"submitted": 0, "total": 2})
        self.assertEqual(
            {action["ability"] for action in server.action_status()},
            {"Weerwolfaanval", "Visioen van de Ziener"},
        )
        with self.assertRaisesRegex(ValueError, "Wacht nog op 2 acties"):
            server.advance_game()
        wolf = self.players_with("werewolf")[0]
        seer = self.players_with("seer")[0]
        victim = next(player for player in server.game["players"] if not server.has_property(player, "isWolf"))
        server.submit_action(wolf, victim["id"])
        self.assertEqual(server.action_progress(), {"submitted": 1, "total": 2})
        with self.assertRaisesRegex(ValueError, "Wacht nog op 1 actie"):
            server.advance_game()
        server.submit_action(seer, wolf["id"])
        server.advance_game()
        self.assertEqual(server.game["phase"], "dawn")

    def test_automatic_setup_avoids_villagers_and_uses_only_complete_roles(self):
        for player_count in range(4, 31):
            with self.subTest(player_count=player_count):
                roles = server.automatic_role_ids(player_count)
                self.assertEqual(len(roles), player_count)
                self.assertNotIn("villager", roles)
                self.assertFalse(set(roles) - server.FULLY_AUTOMATED_ROLES)
                wolves = sum(server.ROLE_MAP[role_id]["isWolf"] for role_id in roles)
                self.assertGreaterEqual(wolves, 1)
                self.assertLess(wolves, player_count - wolves)
        dual_roles = server.automatic_role_ids(8, dual=True)
        self.assertEqual(len(dual_roles), 16)
        self.assertEqual(dual_roles.count("sheriff"), 8)
        self.assertNotIn("villager", dual_roles)

        server.game = server.new_game()
        self.add_players(8)
        server.start_game(dual=True)
        self.assertTrue(all(player["secondaryRole"] == "sheriff" for player in server.game["players"]))
        self.assertTrue(all(player["role"] != "villager" for player in server.game["players"]))

    def test_seer_can_inspect_exactly_one_player_per_night(self):
        self.add_players(4)
        server.start_game()
        wolf = self.players_with("werewolf")[0]
        seer = self.players_with("seer")[0]
        victim = next(player for player in server.game["players"] if player not in (wolf, seer))
        server.submit_action(wolf, victim["id"])
        server.submit_action(seer, wolf["id"])
        state = server.player_state(seer)
        self.assertEqual(state["vision"], {"name": wolf["name"], "isWerewolf": True})
        self.assertEqual(state["targets"], [])
        other = next(player for player in server.game["players"] if player not in (seer, wolf))
        with self.assertRaisesRegex(ValueError, "maar één speler"):
            server.submit_action(seer, other["id"])
        self.assertEqual(server.game["actions"][seer["id"]], wolf["id"])

    def test_werewolf_attack_is_applied_at_dawn(self):
        self.add_players(4)
        server.start_game(role_counts={"werewolf": 1, "seer": 1, "villager": 2})
        wolf = self.players_with("werewolf")[0]
        seer = self.players_with("seer")[0]
        victim = next(player for player in server.game["players"] if player not in (wolf, seer))
        server.submit_action(wolf, victim["id"])
        server.submit_action(seer, wolf["id"])
        server.advance_game()
        self.assertFalse(victim["alive"])
        self.assertEqual(server.game["phase"], "dawn")
        self.assertEqual(server.game["lastEvent"]["type"], "death")
        self.assertEqual(server.game["lastEvent"]["playerId"], victim["id"])

    def test_tied_werewolf_vote_kills_nobody(self):
        self.add_players(6)
        server.start_game(role_counts={"werewolf": 2, "seer": 1, "villager": 3})
        wolves = self.players_with("werewolf")
        targets = [player for player in server.game["players"] if not server.has_property(player, "isWolf")]
        server.submit_action(wolves[0], targets[0]["id"])
        server.submit_action(wolves[1], targets[1]["id"])
        seer = self.players_with("seer")[0]
        server.submit_action(seer, wolves[0]["id"])
        server.advance_game()
        self.assertTrue(all(player["alive"] for player in server.game["players"]))
        self.assertEqual(server.game["lastEvent"]["type"], "safe_night")

    def test_werewolves_cannot_target_each_other(self):
        self.add_players(6)
        server.start_game()
        wolves = self.players_with("werewolf")
        target_ids = {target["id"] for target in server.available_targets(wolves[0])}
        self.assertNotIn(wolves[1]["id"], target_ids)
        with self.assertRaisesRegex(ValueError, "geen geldige keuze"):
            server.submit_action(wolves[0], wolves[1]["id"])

    def test_game_without_seer_does_not_get_stuck(self):
        self.add_players(4)
        server.start_game(role_counts={"werewolf": 1, "villager": 3})
        wolf = self.players_with("werewolf")[0]
        victim = next(player for player in server.game["players"] if player is not wolf)
        server.submit_action(wolf, victim["id"])
        server.advance_game()
        self.assertEqual(server.game["phase"], "dawn")
        self.assertFalse(victim["alive"])

    def test_village_wins_as_soon_as_last_werewolf_dies(self):
        self.add_players(4)
        server.start_game(role_counts={"werewolf": 1, "seer": 1, "villager": 2})
        wolf = self.players_with("werewolf")[0]
        victim = next(player for player in server.game["players"] if player is not wolf and not server.has_role(player, "seer"))
        server.submit_action(wolf, victim["id"])
        seer = self.players_with("seer")[0]
        server.submit_action(seer, wolf["id"])
        server.advance_game()
        server.advance_game()
        server.advance_game()
        for voter in list(server.alive_players()):
            target = wolf if voter is not wolf else next(player for player in server.alive_players() if player is not wolf)
            server.submit_action(voter, target["id"])
        server.advance_game()
        self.assertEqual(server.game["phase"], "ended")
        self.assertEqual(server.game["winner"], "village")
        self.assertEqual(server.game["lastEvent"]["type"], "victory")

    def test_day_vote_requires_every_living_player_and_resolves(self):
        self.add_players(5)
        server.start_game(role_counts={"werewolf": 1, "seer": 1, "villager": 3})
        wolf = self.players_with("werewolf")[0]
        night_target = next(player for player in server.game["players"] if player is not wolf and not server.has_role(player, "seer"))
        server.submit_action(wolf, night_target["id"])
        seer = self.players_with("seer")[0]
        server.submit_action(seer, wolf["id"])
        server.advance_game()
        server.advance_game()
        server.advance_game()
        self.assertEqual(server.game["phase"], "day_vote")
        voters = server.alive_players()
        for voter in voters[:-1]:
            target = next(player for player in voters if player is not voter)
            server.submit_action(voter, target["id"])
        with self.assertRaisesRegex(ValueError, "Wacht nog op 1 actie"):
            server.advance_game()
        last = voters[-1]
        target = next(player for player in voters if player is not last)
        server.submit_action(last, target["id"])
        server.advance_game()
        self.assertIn(server.game["phase"], ("day_result", "ended"))

    def test_rejects_midgame_restart_and_unbalanced_setup(self):
        self.add_players(4)
        server.start_game()
        with self.assertRaisesRegex(ValueError, "al gestart"):
            server.start_game()

        server.game = server.new_game()
        self.add_players(4)
        with self.assertRaisesRegex(ValueError, "more non-Werewolves"):
            server.start_game(role_counts={"werewolf": 2, "villager": 1, "seer": 1})

    def test_minimum_role_count_is_enforced(self):
        self.add_players(4)
        with self.assertRaisesRegex(ValueError, "Vrijmetselaar vereist minstens 2"):
            server.start_game(role_counts={"werewolf": 1, "seer": 1, "mason": 1, "villager": 1})

    def test_cupid_requires_at_least_six_players(self):
        self.add_players(4)
        with self.assertRaisesRegex(ValueError, "minstens 6 spelers"):
            server.start_game(role_counts={"werewolf": 1, "seer": 1, "cupid": 1, "villager": 1})

        server.game = server.new_game()
        self.add_players(6)
        with self.assertRaisesRegex(ValueError, "maar één Cupido"):
            server.start_game(role_counts={"werewolf": 1, "seer": 1, "cupid": 2, "villager": 2})

    def test_only_one_thief_is_allowed(self):
        self.add_players(4)
        with self.assertRaisesRegex(ValueError, "maar één Dief"):
            server.start_game(role_counts={"werewolf": 1, "thief": 2, "villager": 1})

    def test_only_fully_implemented_roles_are_selectable(self):
        selectable_ids = {role["id"] for role in server.selectable_roles()}
        self.assertEqual(selectable_ids, server.FULLY_AUTOMATED_ROLES)
        self.assertIn("doctor", selectable_ids)
        self.assertIn("necromancer", selectable_ids)
        self.assertIn("doppelganger", selectable_ids)
        self.assertNotIn("hunter", selectable_ids)
        self.add_players(4)
        with self.assertRaisesRegex(ValueError, "niet volledig geïmplementeerde rollen"):
            server.start_game(role_counts={"werewolf": 1, "seer": 1, "hunter": 1, "villager": 1})

    def test_cupid_links_two_lovers_and_death_cascades(self):
        players = self.add_players(6)
        for player, role_id in zip(players, ("werewolf", "seer", "cupid", "villager", "villager", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.submit_special_action(players[2], {"targetIds": [players[3]["id"], players[4]["id"]]})
        self.assertEqual(server.game["lovers"], [players[3]["id"], players[4]["id"]])
        lover_state = server.player_state(players[3])
        self.assertIn(players[4]["name"], lover_state["self"]["privateInfo"][0])
        self.assertEqual(lover_state["self"]["lover"]["name"], players[4]["name"])
        self.assertIsNone(server.player_state(players[0])["self"]["lover"])
        eliminated = server.eliminate_with_lovers([players[3]])
        self.assertEqual({player["id"] for player in eliminated}, {players[3]["id"], players[4]["id"]})

    def test_thief_swaps_role_cards_after_first_night(self):
        players = self.add_players(4)
        for player, role_id in zip(players, ("werewolf", "seer", "thief", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.game["seerWasAssigned"] = True
        server.game["thiefActors"] = [players[2]["id"]]
        server.submit_special_action(players[2], {"targetId": players[1]["id"]})
        server.submit_action(players[0], players[3]["id"])
        server.submit_action(players[1], players[0]["id"])
        server.advance_game()
        self.assertEqual(players[2]["role"], "seer")
        self.assertEqual(players[1]["role"], "thief")
        self.assertEqual(server.player_state(players[2])["self"]["roleInfo"][0]["name"], "Ziener")
        self.assertEqual(server.player_state(players[1])["self"]["roleInfo"][0]["name"], "Dief")
        thief_notice = server.player_state(players[2])["self"]["privateInfo"][0]
        robbed_notice = server.player_state(players[1])["self"]["privateInfo"][0]
        self.assertIn("rolkaart van Player 1 gestolen", thief_notice)
        self.assertIn("Je nieuwe rol is Ziener", thief_notice)
        self.assertIn("Je rolkaart is gestolen", robbed_notice)
        self.assertIn("kunt niet opnieuw stelen", robbed_notice)
        self.assertNotIn(players[2]["name"], robbed_notice)
        server.set_phase("night_wolves")
        self.assertTrue(server.is_active_seer(players[2]))
        self.assertGreater(len(server.available_targets(players[2])), 0)
        self.assertIsNone(server.special_action_state(players[1]))

    def test_doppelganger_copies_main_role_without_changing_target(self):
        players = self.add_players(5)
        roles = ("werewolf", "seer", "doppelganger", "villager", "villager")
        for player, role_id in zip(players, roles):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.game["seerWasAssigned"] = True
        server.game["doppelgangerActors"] = [players[2]["id"]]
        state = server.special_action_state(players[2])
        self.assertEqual(state["kind"], "doppelganger")
        self.assertNotIn(players[2]["id"], {target["id"] for target in state["targets"]})
        server.submit_special_action(players[2], {"targetId": players[1]["id"]})
        server.submit_action(players[0], players[4]["id"])
        server.submit_action(players[1], players[0]["id"])
        self.assertEqual(server.action_progress(), {"submitted": 3, "total": 3})
        copy_status = next(status for status in server.action_status() if status["playerId"] == players[2]["id"])
        self.assertEqual(copy_status["detail"], "Kopieert Player 1: Ziener")

        server.advance_game()

        self.assertEqual(players[2]["role"], "seer")
        self.assertEqual(players[1]["role"], "seer")
        self.assertIsNone(server.special_action_state(players[2]))
        self.assertTrue(any("Kopieert Player 1: Ziener" in entry for entry in server.game["narratorLog"]))

    def test_thief_keeps_consumed_resources_with_stolen_role_card(self):
        players = self.add_players(5)
        roles = ("werewolf", "seer", "witch", "thief", "villager")
        for player, role_id in zip(players, roles):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.game["seerWasAssigned"] = True
        server.game["thiefActors"] = [players[3]["id"]]
        server.submit_action(players[0], players[4]["id"])
        server.submit_action(players[1], players[0]["id"])
        server.submit_special_action(players[2], {"choice": "revive"})
        server.submit_special_action(players[3], {"targetId": players[2]["id"]})

        server.advance_game()

        self.assertEqual(players[3]["role"], "witch")
        self.assertTrue(players[3]["witchReviveUsed"])
        self.assertEqual(players[2]["role"], "thief")
        server.set_phase("night_wolves")
        stolen_witch = server.special_action_state(players[3])
        self.assertFalse(stolen_witch["canRevive"])
        self.assertTrue(stolen_witch["canKill"])

    def test_doppelganger_resolves_before_thief_swap(self):
        players = self.add_players(5)
        roles = ("werewolf", "seer", "doppelganger", "thief", "villager")
        for player, role_id in zip(players, roles):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.game["seerWasAssigned"] = True
        server.game["doppelgangerActors"] = [players[2]["id"]]
        server.game["thiefActors"] = [players[3]["id"]]
        server.submit_special_action(players[2], {"targetId": players[1]["id"]})
        server.submit_special_action(players[3], {"targetId": players[2]["id"]})
        server.submit_action(players[0], players[4]["id"])
        server.submit_action(players[1], players[0]["id"])

        server.advance_game()

        self.assertEqual(players[1]["role"], "seer")
        self.assertEqual(players[2]["role"], "thief")
        self.assertEqual(players[3]["role"], "seer")

    def test_guardian_angel_blocks_werewolf_attack(self):
        players = self.add_players(4)
        for player, role_id in zip(players, ("werewolf", "seer", "guardian_angel", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.game["seerWasAssigned"] = True
        server.submit_action(players[0], players[3]["id"])
        server.submit_action(players[1], players[0]["id"])
        server.submit_special_action(players[2], {"targetId": players[3]["id"]})
        self.assertEqual(server.action_progress(), {"submitted": 3, "total": 3})
        guardian_status = next(status for status in server.action_status() if status["playerId"] == players[2]["id"])
        self.assertEqual(guardian_status["detail"], "Beschermt Player 3")
        server.advance_game()
        self.assertTrue(players[3]["alive"])
        self.assertEqual(server.game["lastEvent"]["type"], "safe_night")
        self.assertIn("De Beschermengel blokkeerde de aanval op Player 3.", server.game["narratorLog"])
        self.assertEqual(server.host_state()["narratorLog"], server.game["narratorLog"])
        self.assertNotIn("narratorLog", server.display_state())

    def test_guardian_angel_may_protect_self(self):
        players = self.add_players(4)
        players[0]["role"] = "guardian_angel"
        for player in players[1:]:
            player["role"] = "villager"
        server.game["phase"] = "night_wolves"
        server.submit_special_action(players[0], {"targetId": players[0]["id"]})
        self.assertEqual(server.game["specialActions"][players[0]["id"]]["targetId"], players[0]["id"])
        self.assertIn("jezelf", server.player_instruction(players[0]))

    def test_doctor_blocks_attack_and_self_save_is_consumed_only_on_success(self):
        players = self.add_players(4)
        for player, role_id in zip(players, ("werewolf", "seer", "doctor", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.game["seerWasAssigned"] = True
        server.submit_action(players[0], players[2]["id"])
        server.submit_action(players[1], players[0]["id"])
        server.submit_special_action(players[2], {"targetId": players[2]["id"]})
        server.advance_game()

        self.assertTrue(players[2]["alive"])
        self.assertTrue(players[2]["doctorSelfSaveUsed"])
        self.assertIn("De Dokter blokkeerde de aanval op Player 2.", server.game["narratorLog"])
        server.set_phase("night_wolves")
        self.assertNotIn(players[2]["id"], {target["id"] for target in server.special_action_state(players[2])["targets"]})

        server.game = server.new_game()
        players = self.add_players(4)
        for player, role_id in zip(players, ("werewolf", "seer", "doctor", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["seerWasAssigned"] = True
        server.submit_action(players[0], players[3]["id"])
        server.submit_action(players[1], players[0]["id"])
        server.submit_special_action(players[2], {"targetId": players[2]["id"]})
        server.advance_game()
        self.assertFalse(players[2].get("doctorSelfSaveUsed", False))

    def test_necromancer_revives_latest_death_once_or_may_pass(self):
        players = self.add_players(5)
        for player, role_id in zip(players, ("werewolf", "seer", "necromancer", "villager", "villager")):
            player["role"] = role_id
        players[3]["alive"] = False
        server.game["recentlyDeadIds"] = [players[3]["id"]]
        server.game["phase"] = "night_wolves"
        server.game["round"] = 2
        server.game["seerWasAssigned"] = True
        server.submit_special_action(players[2], {"choice": "pass"})
        self.assertFalse(players[2].get("necromancerReviveUsed", False))

        server.game["specialActions"].clear()
        server.submit_special_action(players[2], {"choice": "revive", "targetId": players[3]["id"]})
        server.submit_action(players[0], players[4]["id"])
        server.submit_action(players[1], players[0]["id"])
        server.advance_game()

        self.assertTrue(players[3]["alive"])
        self.assertTrue(players[2]["necromancerReviveUsed"])
        server.set_phase("night_wolves")
        self.assertIsNone(server.special_action_state(players[2]))
        self.assertFalse(players[4]["alive"])
        self.assertIn("Teruggekeerd: Player 3.", server.game["narratorLog"])

    def test_guardian_and_witch_actions_resolve_in_parallel(self):
        players = self.add_players(5)
        roles = ("werewolf", "seer", "guardian_angel", "witch", "villager")
        for player, role_id in zip(players, roles):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.game["seerWasAssigned"] = True
        server.submit_action(players[0], players[4]["id"])
        server.submit_action(players[1], players[0]["id"])
        server.submit_special_action(players[2], {"targetId": players[4]["id"]})
        server.submit_special_action(players[3], {"choice": "revive"})

        server.advance_game()

        self.assertTrue(players[4]["alive"])
        self.assertTrue(players[3]["witchReviveUsed"])
        self.assertTrue(any("Heks" in entry and "Geneest Player 4" in entry for entry in server.game["narratorLog"]))
        self.assertIn("De Beschermengel blokkeerde de aanval op Player 4.", server.game["narratorLog"])

    def test_controller_gets_private_ordered_narrator_instructions(self):
        players = self.add_players(6)
        roles = ("werewolf", "seer", "guardian_angel", "witch", "doctor", "cupid")
        for player, role_id in zip(players, roles):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.game["seerWasAssigned"] = True

        guide = server.host_state()["narratorGuide"]
        titles = [step["title"] for step in guide["steps"]]
        self.assertLess(titles.index("Cupido"), titles.index("Heks"))
        self.assertLess(titles.index("Weerwolven"), titles.index("Heks"))
        self.assertEqual(next(step for step in guide["steps"] if step["title"] == "Beschermengel")["mode"], "automatic")
        doctor = next(step for step in guide["steps"] if step["title"] == "Dokter")
        self.assertEqual(doctor["mode"], "automatic")
        self.assertIn("Beschermt elke nacht", doctor["text"])
        self.assertNotIn("narratorGuide", server.display_state())
        self.assertNotIn("narratorGuide", server.player_state(players[0]))

        players[1]["alive"] = False
        players[4]["role"] = "apprentice_seer"
        apprentice_guide = server.narrator_guide()
        seer_step = next(step for step in apprentice_guide["steps"] if step["title"] == "Ziener")
        self.assertIn(players[4]["name"], seer_step["text"])

    def test_witch_waits_for_wolves_then_can_save_once(self):
        players = self.add_players(4)
        for player, role_id in zip(players, ("werewolf", "seer", "witch", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        state = server.special_action_state(players[2])
        self.assertTrue(state["waitingForWolves"])
        with self.assertRaisesRegex(ValueError, "Wacht tot de weerwolven"):
            server.submit_special_action(players[2], {"choice": "pass"})
        server.submit_action(players[0], players[3]["id"])
        server.submit_action(players[1], players[0]["id"])
        state = server.special_action_state(players[2])
        self.assertEqual(state["wolfVictim"]["id"], players[3]["id"])
        server.submit_special_action(players[2], {"choice": "revive"})
        server.advance_game()
        self.assertTrue(players[3]["alive"])
        self.assertTrue(players[2]["witchReviveUsed"])

    def test_witch_poison_is_one_use_and_kills_target(self):
        players = self.add_players(5)
        for player, role_id in zip(players, ("werewolf", "seer", "witch", "villager", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["round"] = 1
        server.submit_action(players[0], players[3]["id"])
        server.submit_action(players[1], players[0]["id"])
        server.submit_special_action(players[2], {"choice": "kill", "targetId": players[4]["id"]})
        server.advance_game()
        self.assertFalse(players[3]["alive"])
        self.assertFalse(players[4]["alive"])
        self.assertTrue(players[2]["witchKillUsed"])
        server.game["phase"] = "night_wolves"
        self.assertFalse(server.special_action_state(players[2])["canKill"])

    def test_sheriff_is_public_and_vote_counts_twice(self):
        players = self.add_players(3)
        players[0]["role"] = "villager"
        players[0]["secondaryRole"] = "sheriff"
        players[1]["role"] = "villager"
        players[2]["role"] = "villager"
        server.game["phase"] = "day_vote"
        server.game["actions"] = {
            players[0]["id"]: players[1]["id"],
            players[1]["id"]: players[2]["id"],
            players[2]["id"]: players[2]["id"],
        }
        target_id, tied = server.tally_votes()
        self.assertIsNone(target_id)
        self.assertTrue(tied)
        self.assertEqual(server.public_players()[0]["publicTitles"], ["Sheriff"])

        players[0]["secondaryRole"] = None
        target_id, tied = server.tally_votes()
        self.assertEqual(target_id, players[2]["id"])
        self.assertFalse(tied)

    def test_roles_are_revealed_only_after_game_ends(self):
        players = self.add_players(4)
        for player, role_id in zip(players, ("werewolf", "seer", "witch", "villager")):
            player["role"] = role_id
        players[0]["secondaryRole"] = "sheriff"
        server.game["phase"] = "day_vote"
        self.assertTrue(all(player["revealedRoles"] == [] for player in server.public_players()))
        server.game["phase"] = "ended"
        public = server.public_players()
        self.assertEqual([role["id"] for role in public[0]["revealedRoles"]], ["werewolf", "sheriff"])
        self.assertEqual(public[1]["revealedRoles"][0]["id"], "seer")

    def test_rematch_keeps_player_sessions_and_returns_to_lobby(self):
        players = self.add_players(4)
        original_tokens = [player["token"] for player in players]
        original_codes = [player["resumeCode"] for player in players]
        players[0]["connected"] = True
        for player, role_id in zip(players, ("werewolf", "seer", "witch", "villager")):
            player["role"] = role_id
            player["alive"] = False
        server.game["phase"] = "ended"
        server.game["winner"] = "village"
        server.game["round"] = 3

        server.prepare_rematch()

        self.assertEqual(server.game["phase"], "lobby")
        self.assertEqual(server.game["round"], 0)
        self.assertEqual([player["token"] for player in server.game["players"]], original_tokens)
        self.assertEqual([player["resumeCode"] for player in server.game["players"]], original_codes)
        self.assertTrue(server.game["players"][0]["connected"])
        self.assertTrue(all(player["alive"] and player["role"] is None for player in server.game["players"]))

    def test_rematch_is_rejected_before_game_ends(self):
        self.add_players(4)
        server.game["phase"] = "day_vote"
        with self.assertRaisesRegex(ValueError, "pas na het einde"):
            server.prepare_rematch()

    def test_oversized_avatar_is_safely_ignored(self):
        with mock.patch("base64.b64decode", return_value=b"x" * 2_750_001):
            self.assertIsNone(server.process_avatar("data:image/jpeg;base64,anything"))

    def test_mason_minion_hierophant_and_mortician_information(self):
        players = self.add_players(6)
        assignments = ["werewolf", "minion", "hierophant", "mortician", "mason", "mason"]
        for player, role_id in zip(players, assignments):
            player["role"] = role_id
        server.game["phase"] = "day_discussion"

        minion_state = server.player_state(players[1])
        self.assertEqual([mate["name"] for mate in minion_state["self"]["teammates"]], [players[0]["name"]])
        self.assertIn("2 spelers van Team Weerwolf", server.player_state(players[2])["self"]["privateInfo"][0])
        self.assertEqual([mate["name"] for mate in server.player_state(players[4])["self"]["teammates"]], [players[5]["name"]])

        server.game["lastEvent"] = {"type": "death", "playerId": players[5]["id"], "message": "nacht"}
        self.assertIn("nachtelijke aanval", server.player_state(players[3])["self"]["privateInfo"][0])

    def test_werewolves_and_minion_know_the_complete_pack(self):
        players = self.add_players(6)
        roles = ("werewolf", "werewolf", "minion", "seer", "doctor", "guardian_angel")
        for player, role_id in zip(players, roles):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        players[1]["alive"] = False

        first_wolf_pack = server.player_state(players[0])["self"]["teammates"]
        self.assertEqual(first_wolf_pack, [{"name": players[1]["name"], "alive": False}])
        minion_pack = server.player_state(players[2])["self"]["teammates"]
        self.assertEqual(
            minion_pack,
            [{"name": players[0]["name"], "alive": True}, {"name": players[1]["name"], "alive": False}],
        )
        self.assertEqual(server.player_state(players[3])["self"]["teammates"], [])

    def test_apprentice_seer_activates_after_seer_dies(self):
        players = self.add_players(4)
        for player, role_id in zip(players, ("werewolf", "seer", "apprentice_seer", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        server.game["seerWasAssigned"] = True
        self.assertFalse(server.is_active_seer(players[2]))
        players[1]["alive"] = False
        self.assertTrue(server.is_active_seer(players[2]))
        self.assertEqual(len(server.available_targets(players[2])), 2)

    def test_night_instruction_explains_automatic_and_host_guided_actions(self):
        players = self.add_players(4)
        for player, role_id in zip(players, ("mystic_wolf", "doctor", "villager", "villager")):
            player["role"] = role_id
        server.game["phase"] = "night_wolves"
        self.assertIn("weerwolven aanvallen", server.player_instruction(players[0]))
        self.assertIn("speciale kracht", server.player_instruction(players[0]))
        self.assertIn("Dokter", server.player_instruction(players[1]))
        self.assertNotIn("spelleider", server.player_instruction(players[1]))

    def test_fool_and_tanner_receive_independent_day_vote_wins(self):
        for role_id in ("fool", "tanner"):
            with self.subTest(role=role_id):
                server.game = server.new_game()
                players = self.add_players(4)
                for player, assigned in zip(players, ("werewolf", role_id, "seer", "villager")):
                    player["role"] = assigned
                server.game["phase"] = "day_vote"
                for voter in players:
                    target = players[1] if voter is not players[1] else players[0]
                    server.submit_action(voter, target["id"])
                server.advance_game()
                self.assertEqual(server.game["specialWinners"][0]["role"], role_id)


if __name__ == "__main__":
    unittest.main()
