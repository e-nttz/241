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

sql(f"select host_start('{sid}')"); nxt(); ans("Ana", 1); nxt(); nxt()
# 1) Thématique piégée avant le choix : 4 propositions mélangées
orders=set()
sql(f"select hacker_action('{code}','{hc}','extra_all')", uid=None)
sql(f"select candidate_choose_theme('{tok['Ana']}', 0)", uid=None)
q = state()["question"]
check(sorted(q["order"]) == [0,1,2,3] and len(q["choices"]) == 4, "ordre = permutation des 4 propositions")
check("correct" not in q, "la bonne réponse ne fuit toujours pas")
hvw = j(f"select host_view('{sid}')"); hk = j(f"select hacker_view('{code}','{hc}')", uid=None)
check(hvw["order"] == q["order"] == hk["current"]["order"], "pupitre et Hacker reçoivent le même ordre")
# la réponse reste stockée en indice d'origine : répondre « D » (indice 3) est faux, « A » (0) est juste
ans("Ben", 3); ans("Ana", 0); ans("Cid", 0); ans("Dan", 0)
nxt(); st_ = nxt()
names = {p["id"]: p["pseudo"] for p in st_["players"]}
check([names[i] for i in st_["ui"]["eliminated_ids"]] == ["Ben"], "correction inchangée (indices d'origine)")
# 2) 4e proposition ajoutée en direct : insérée sans déplacer les 3 autres ; statistique sur 40 tirages
pos=[]
for k in range(40):
    o = j("select to_jsonb(_insert_extra(null))")
    assert [x for x in o if x != 3] == [0,1,2]; pos.append(o.index(3))
check(set(pos) == {0,1,2,3}, f"position de la 4e proposition variée : {sorted(set(pos))}")
for k in range(30): orders.add(tuple(j("select to_jsonb(_shuffle4())")))
check(len(orders) > 5, f"mélange complet varié ({len(orders)} ordres distincts sur 30)")
# 3) Annuler restaure l'ordre ; changer de question le réinitialise
nxt(); sql(f"select candidate_choose_theme('{tok['Ana']}', 0)", uid=None)
before = state()["question"]["order"]
sql(f"select hacker_action('{code}','{hc}','extra_choice','{{\"text\":\"Live\"}}')", uid=None)
after = state()["question"]["order"]
check(len(after) == 4 and [x for x in after if x != 3] == before, "en direct : la 4e est insérée, les autres ne bougent pas")
sql(f"select host_undo('{sid}')")
check(state()["question"]["order"] == before, "annuler restaure l'ordre précédent")
sql(f"select use_bonus('{tok['Ana']}', 'change')", uid=None)
check(state()["question"]["order"] == [0,1,2], "changer de question : ordre réinitialisé")
print("ALL OK")
