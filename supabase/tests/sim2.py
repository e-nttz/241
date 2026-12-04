"""Tests des règles du 4 décembre : réponse modifiable, éliminés qui jouent, 4e proposition avant thème, sons."""
import json, subprocess, uuid, time

DB = ["psql", "-h", "/tmp", "-p", "5499", "-U", "postgres", "-d", "t", "-tA", "-v", "ON_ERROR_STOP=1", "-q"]
UID = str(uuid.uuid4())

def sql(q, uid=UID, ok=True):
    r = subprocess.run(DB + ["-c", (f"set test.uid = '{uid}';" if uid else "") + q], capture_output=True, text=True)
    if r.returncode:
        if ok: raise RuntimeError(r.stderr)
        return ("ERR", r.stderr.split("ERROR:")[-1].strip().split("\n")[0])
    return r.stdout.strip()
j = lambda q, **k: json.loads(sql(q, **k))
lit = lambda s: "'" + s.replace("'", "''") + "'"
state = lambda: j(f"select state from session_public where session_id='{sid}'")
def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    assert cond, msg

sql(f"insert into auth.users(id) values ('{UID}')")
game = sql("insert into games(name) values ('T2') returning id")
ths = [sql(f"insert into themes(game_id,name) values ('{game}','Th{i}') returning id") for i in range(3)]
for lvl in (1, 2, 3):
    for th in ths:
        for k in range(2):
            sql(f"insert into questions(game_id,theme_id,level,prompt,choice1,choice2,choice3,correct,extra_choice) values ('{game}','{th}',{lvl},'L{lvl} {th[:4]} {k}','A','B','C',0,'D-db')")
for k in range(3):
    sql(f"insert into questions(game_id,theme_id,level,prompt,choice1,choice2,choice3,correct,is_selection) values ('{game}','{ths[0]}',1,'S{k}','A','B','C',1,true)")
st = {"rounds": 1, "turns": 3, "selection_time": 20, "question_time": 20, "points": [10, 20, 30], "themes_per_turn": 3,
      "cand_bonus": {"change": 1, "see": 1, "remove": 1}, "public_bonus": {"remove": 1, "dist": 1}, "immunity_streak": 5}
sid = sql(f"select host_create_session('{game}', {lit(json.dumps(st))}::jsonb)")
code = sql(f"select code from sessions where id='{sid}'"); hc = sql(f"select hacker_code from sessions where id='{sid}'")
tok = {n: j(f"select join_session('{code}', '{n}')", uid=None)["token"] for n in ["Ana", "Ben", "Cid", "Dan"]}
ans = lambda n, c, ok=True: sql(f"select submit_answer('{tok[n]}', {c})", uid=None, ok=ok)
nxt = lambda: (sql(f"select host_next('{sid}')"), state())[1]
ev = lambda: state()["event"]

sql(f"select host_start('{sid}')"); nxt()   # -> sélection
# Réponse modifiable pendant la sélection : le dernier choix compte, avec son horodatage
ans("Ben", 1); time.sleep(0.05); ans("Ana", 0); time.sleep(0.05); ans("Ana", 1)
st_ = nxt()
check(st_["ui"]["champion"] == "Ben", "sélection : changement de réponse => horodatage du dernier choix (Ben plus rapide)")
check(ev()["sounds"] == ["answers_closed", "champion"], "son « fin des réponses » puis « champion »")

st_ = nxt()   # tour 1 : choix de thématique
check(ev()["type"] == "themes" and ev()["sounds"] == ["themes"], "son « choix de la thématique » au début du tour")
# Hacker : piège la thématique 1 avant le choix
r = sql(f"select hacker_action('{code}','{hc}','extra_choice','{{}}')", uid=None, ok=False)
check(r[0] == "ERR" and "piéger" in r[1], "piège sans thématique désignée : refusé")
sql(f"select hacker_action('{code}','{hc}','extra_choice', '{{\"idx\":1,\"text\":\"Piège\"}}')", uid=None)
hv = j(f"select hacker_view('{code}','{hc}')", uid=None)
check(hv["options"][1]["armed_extra"] == "Piège", "hacker_view montre la thématique piégée")
check("extra" not in json.dumps(state()["themes"]), "le piège n'apparaît pas dans l'état public")
r = sql(f"select hacker_action('{code}','{hc}','extra_choice', '{{\"idx\":1,\"text\":\"Autre\"}}')", uid=None, ok=False)
check(r[0] == "ERR", "double piège sur la même thématique refusé")
sql(f"select candidate_choose_theme('{tok['Ben']}', 1)", uid=None)
check(state()["question"]["choices"] == ["A", "B", "C", "Piège"], "la 4e proposition piégée s'affiche dès la question")

# Réponse modifiable pendant la question
ans("Ana", 1); ans("Ana", 0)
check(json.loads(sql(f"select player_view('{tok['Ana']}')", uid=None))["my_answer"] == 0, "la réponse modifiée est bien enregistrée")
ans("Ben", 0); ans("Cid", 2); ans("Dan", 0)
# bonus « retirer » après avoir répondu
r = j(f"select use_bonus('{tok['Dan']}', 'remove')", uid=None)
check(r["ok"], "bonus « retirer » utilisable après avoir répondu")
st_ = nxt()
check(ev()["sounds"] == ["answers_closed"], "son « fin des réponses » à la clôture")
st_ = nxt()  # révélation
ui = st_["ui"]
names = {p["id"]: p["pseudo"] for p in st_["players"]}
check(sorted(names[i] for i in ui["correct_ids"]) == ["Ana", "Ben", "Dan"], "correct_ids pour les sons personnels")
check([names[i] for i in ui["wrong_ids"]] == ["Cid"] and [names[i] for i in ui["eliminated_ids"]] == ["Cid"], "wrong_ids / eliminated_ids")

# Tour 2 : Cid éliminé peut répondre, sans effet
nxt(); sql(f"select candidate_choose_theme('{tok['Ben']}', 0)", uid=None)
r = ans("Cid", 0)
check(json.loads(r)["ok"], "un joueur éliminé peut répondre")
ans("Ben", 0); ans("Ana", 0); ans("Dan", 0)
hvw = j(f"select host_view('{sid}')")
check(hvw["answered"] == 3 and hvw["answered_out"] == 1, "pupitre : compteur des joueurs en jeu séparé des éliminés")
sql(f"select use_bonus('{tok['Ana']}', 'dist')", uid=None)
d = json.loads(sql(f"select player_view('{tok['Ana']}')", uid=None))["dist"]
check(d["total"] == 1, "répartition des réponses : sans le candidat ni les éliminés")
nxt(); st_ = nxt()
cid = [p for p in st_["players"] if p["pseudo"] == "Cid"][0]
check(cid["status"] == "eliminated" and cid["score"] == 0, "la bonne réponse d'un éliminé ne le remet pas en jeu ni ne compte")
check(any(names.get(i) == "Cid" for i in st_["ui"]["correct_ids"]), "…mais elle apparaît dans correct_ids (effet personnel)")
exp = j(f"select host_export('{sid}')")
check(any(a["joueur"] == "Cid" and a["hors_jeu"] for a in exp["answers"]), "export : colonne hors_jeu")

# Fin de manche : musique de victoire
nxt(); sql(f"select host_choose_theme('{sid}', 0)"); nxt(); nxt(); st_ = nxt()
check(st_["phase"] == "round_end" and ev()["sounds"] == ["victory"], "musique de victoire en fin de manche")

# Sons personnels toujours chargés chez les joueurs
sql(f"insert into sounds(event,name,path) values ('correct','c.mp3','x/c.mp3'),('background','b.mp3','x/b.mp3'),('victory','v.mp3','x/v.mp3')")
ps = j(f"select player_sounds('{sid}')", uid=None)
check(sorted(p["event"] for p in ps) == ["correct"], "player_sounds : sons personnels inclus d'office, les autres seulement si cochés")
print("ALL OK")
