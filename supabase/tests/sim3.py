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

sql(f"select host_start('{sid}')"); nxt(); ans("Ana", 1); nxt(); nxt()   # -> tour 1, choix de thématique
# une question du tour sans 4e proposition enregistrée
hv = j(f"select hacker_view('{code}','{hc}')", uid=None)
sql(f"update questions set extra_choice = null where prompt = {lit(hv['options'][2]['prompt'])}")
sql(f"select hacker_action('{code}','{hc}','extra_choice', '{{\"idx\":0,\"text\":\"Manuel\"}}')", uid=None)
r = j(f"select hacker_action('{code}','{hc}','extra_all')", uid=None)
check(r["result"]["count"] == 1, "piège global : 1 thématique ajoutée (1 déjà piégée, 1 sans 4e proposition)")
hv = j(f"select hacker_view('{code}','{hc}')", uid=None)
check([o["armed_extra"] for o in hv["options"]] == ["Manuel", "D-db", None], "le piège manuel est conservé, la proposition enregistrée est ajoutée")
check(ev()["type"] == "hacker", "annonce Hacker diffusée")
r = sql(f"select hacker_action('{code}','{hc}','extra_all')", uid=None, ok=False)
check(r[0] == "ERR" and "Aucune" in r[1], "second piège global refusé avec un message clair")
sql(f"select candidate_choose_theme('{tok['Ana']}', 1)", uid=None)
check(state()["question"]["choices"][-1] == "D-db", "la thématique choisie affiche sa 4e proposition")
sql(f"select host_undo('{sid}')"); sql(f"select host_undo('{sid}')")
hv = j(f"select hacker_view('{code}','{hc}')", uid=None)
check(state()["phase"] == "theme_choice" and [o["armed_extra"] for o in hv["options"]] == ["Manuel", None, None], "annulation du piège global possible")
print("ALL OK")
