"""Simulation d'une partie complète contre le moteur SQL (Postgres local)."""
import json, subprocess, sys, time, uuid

DB = ["psql", "-h", "/tmp", "-p", "5499", "-U", "postgres", "-d", "t", "-tA", "-v", "ON_ERROR_STOP=1", "-q"]
UID = str(uuid.uuid4())


def sql(q, uid=UID, ok=True):
    pre = f"set test.uid = '{uid}';" if uid else "set test.uid = '';"
    r = subprocess.run(DB + ["-c", pre + q], capture_output=True, text=True)
    if r.returncode != 0:
        if ok:
            raise RuntimeError(r.stderr.strip())
        return ("ERR", r.stderr.strip().split("ERROR:")[-1].strip().split("\n")[0])
    out = r.stdout.strip()
    return out


def j(q, **kw):
    out = sql(q, **kw)
    return json.loads(out) if out and not isinstance(out, tuple) else out


def state(sid):
    return j(f"select state from session_public where session_id='{sid}'")


def lit(s):
    return "'" + s.replace("'", "''") + "'"


sql(f"insert into auth.users(id,email) values ('{UID}','anim@test.be')")
game = sql("insert into games(name) values ('Démo') returning id")
themes = [sql(f"insert into themes(game_id,name) values ('{game}','{n}') returning id") for n in ["Histoire", "Sciences", "Sport", "Cinéma"]]
for lvl in range(1, 4):
    for ti, th in enumerate(themes):
        for k in range(2):
            sql(f"insert into questions(game_id,theme_id,level,prompt,choice1,choice2,choice3,correct,extra_choice) values "
                f"('{game}','{th}',{lvl},'Q L{lvl} T{ti} #{k}','A','B','C',0,'D')")
for k in range(4):
    sql(f"insert into questions(game_id,theme_id,level,prompt,choice1,choice2,choice3,correct,is_selection) values "
        f"('{game}','{themes[0]}',1,'Sélection {k}','A','B','C',1,true)")

settings = {"rounds": 2, "turns": 3, "selection_time": 5, "question_time": 5, "points": [10, 20, 30],
            "themes_per_turn": 3, "cand_bonus": {"change": 1, "see": 1, "remove": 1},
            "public_bonus": {"remove": 1, "dist": 1}, "immunity_streak": 2}
print("stock:", j(f"select stock_check('{game}', {lit(json.dumps(settings))}::jsonb)")["ok"])
sid = sql(f"select host_create_session('{game}', {lit(json.dumps(settings))}::jsonb, 'Test')")
code = state(sid)["code"]
print("code", code)

players = {}
for name in ["Alice", "Bob", "Chloé", "David", "Emma", "Farid"]:
    r = j(f"select join_session({lit(code.lower())}, {lit(name)})", uid=None)
    players[name] = r["token"]
sql(f"select host_sync('{sid}')"); print("players after sync:", len(state(sid)["players"]))
print("dup pseudo:", sql(f"select join_session('{code}', 'alice')", uid=None, ok=False))
print("anon cannot host:", sql(f"select host_next('{sid}')", uid=None, ok=False))

r = j(f"select host_start('{sid}')"); print("start ok", r["ok"], "phase", state(sid)["phase"])
print("join locked:", sql(f"select join_session('{code}', 'Zoé')", uid=None, ok=False))


def ans(name, choice, ok=True):
    return sql(f"select submit_answer('{players[name]}', {choice})", uid=None, ok=ok)


def pv(name):
    return j(f"select player_view('{players[name]}')", uid=None)


def nxt():
    sql(f"select host_next('{sid}')")
    return state(sid)


st = nxt()  # intro -> selection
assert st["phase"] == "selection_question", st["phase"]
assert "correct" not in st["question"], "fuite de la bonne réponse !"
ans("Bob", 0); time.sleep(0.01); ans("Alice", 1); time.sleep(0.01); ans("Chloé", 1)
print("double answer:", ans("Alice", 1, ok=False))
st = nxt()  # close selection
print("selection:", st["phase"], st["ui"])
assert st["ui"]["champion"] == "Alice"

st = nxt()  # turn 1 theme choice
print("turn", st["turn_no"], "themes", [t["name"] for t in st["themes"]])
# bonus candidat : voir les questions
print(j(f"select use_bonus('{players['Alice']}', 'see')", uid=None))
print("peek:", [p["prompt"] for p in pv("Alice")["peek"]])
# Hacker : change les thématiques
hc = j(f"select host_view('{sid}')")["hacker_code"]
print("hacker reroll:", j(f"select hacker_action({lit(code)}, {lit(hc)}, 'reroll_themes')", uid=None)["ok"])
sql(f"select candidate_choose_theme('{players['Alice']}', 0)", uid=None)
st = state(sid); print("question:", st["question"]["prompt"], st["question"]["choices"])
hv = j(f"select hacker_view({lit(code)}, {lit(hc)})", uid=None)
print("hacker sees correct:", hv["current"]["correct"])
# Hacker : 4e proposition
j(f"select hacker_action({lit(code)}, {lit(hc)}, 'extra_choice')", uid=None)
print("choices now:", state(sid)["question"]["choices"])
# bonus public retirer
print("Bob remove:", j(f"select use_bonus('{players['Bob']}', 'remove')", uid=None))
print("Bob removed:", pv("Bob")["removed"])
# Alice (candidat) bonne réponse, Bob faux, Chloé bon, David pas de réponse, Emma bon, Farid faux
ans("Alice", 0); ans("Chloé", 0); ans("Emma", 0); ans("Farid", 2)
ans("Bob", 1 if 1 not in pv("Bob")["removed"] else 2)
print("Emma dist:", j(f"select use_bonus('{players['Emma']}', 'dist')", uid=None), pv("Emma")["dist"])
st = nxt()  # close
assert st["phase"] == "closed"
st = nxt()  # reveal
print("reveal:", st["ui"], "pot", st["pot"])
assert st["pot"] == 10 and st["ui"]["eliminated_now"] == 3

# Tour 2 : candidat se trompe -> repêchage
st = nxt(); sql(f"select candidate_choose_theme('{players['Alice']}', 1)", uid=None)
print("change question:", j(f"select use_bonus('{players['Alice']}', 'change')", uid=None))
ans("Alice", 1); ans("Chloé", 0); ans("Emma", 0)
j(f"select hacker_action({lit(code)}, {lit(hc)}, 'double_rescue')", uid=None)
nxt(); st = nxt()
print("reveal2:", st["ui"]["rescued"], "pot", st["pot"], "immunity:", st["ui"].get("immunity"))
assert len(st["ui"]["rescued"]) == 2

# Annuler la révélation
print("undo:", sql(f"select host_undo('{sid}')"))
st = state(sid); print("after undo phase", st["phase"], "pot", st["pot"])
assert st["phase"] == "closed"
st = nxt(); print("re-reveal rescued", [x["pseudo"] for x in st["ui"]["rescued"]])

# Tour 3
st = nxt(); sql(f"select host_choose_theme('{sid}', 0)")
alive = [p["pseudo"] for p in st["players"] if p["status"] == "alive" and p["role"] == "public"]
print("alive public:", alive)
ans("Alice", 0)
for n in alive:
    ans(n, 1)  # tous faux (immunité éventuelle)
nxt(); st = nxt()
print("reveal3: elim", st["ui"]["eliminated_now"], "saved", st["ui"]["saved"], "pot", st["pot"])
st = nxt()
print("round_end:", st["phase"], st["ui"])
exp_gain = st["ui"]["pot"] if st["ui"]["survivors"] == 0 else st["ui"]["pot"] // (st["ui"]["survivors"] + 1)
assert st["ui"]["gain"] == exp_gain

# Manche 2 : vérifier que les questions ne reviennent pas
st = nxt(); print("round2 phase", st["phase"], "round", st["round_no"])
used_before = int(sql(f"select count(*) from used_questions where session_id='{sid}'"))
ans("David", 1); st = nxt(); print("champion r2:", st["ui"].get("champion"))
for t in range(3):
    st = nxt()
    cand = st["candidate"]["pseudo"]
    sql(f"select host_choose_theme('{sid}', 0)")
    ans(cand, 0)
    nxt(); st = nxt()
st = nxt(); print("round2 end:", st["ui"])
dups = sql(f"select count(*) from (select t.question_id from turns t where t.session_id='{sid}' and t.question_id is not null group by 1 having count(*)>1) x")
print("questions répétées:", dups)
st = nxt(); print("final:", st["phase"], st["ui"])
exp = j(f"select host_export('{sid}')")
print("export rows:", len(exp["rounds"]), len(exp["answers"]), len(exp["players"]), len(exp["events"]))
# Isolation : un autre animateur ne voit rien
other = str(uuid.uuid4()); sql(f"insert into auth.users(id) values ('{other}')")
print("other host:", sql(f"select host_view('{sid}')", uid=other, ok=False))
print("ALL OK")
