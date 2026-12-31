# Ersatzserver nach der abgesprochenen Schnittstelle, echte Git-Commits in einem Wegwerf-Repo.
import http.server,json,threading,subprocess,tempfile,os,pathlib,time,sys
H=pathlib.Path(__file__).with_name("pre-commit"); L={"id":"lock-1","owner":"Codex","paths":["public"]}; seen=[]
cov=lambda a,b:b==a or b.startswith(a.rstrip("/")+"/")
class S(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a):pass
    def do_POST(s):
        b=json.loads(s.rfile.read(int(s.headers["Content-Length"])));seen.append(b);c=200
        if len(b["paths"])>256 or mode=="400": c,r=400,{"error":"invalid_request"}
        elif mode=="404": c,r=404,{"error":"not_found"}
        elif mode=="html": r="<html>"
        elif b.get("lock_id"): ok=b["lock_id"]==L["id"] and all(any(cov(l,p) for l in L["paths"]) for p in b["paths"]);r={"ok":ok,"reason":"covered" if ok else "not_covered" if b["lock_id"]==L["id"] else "missing_or_expired"}
        else: ok=not any(cov(l,p) for l in L["paths"] for p in b["paths"]);r={"ok":ok,"reason":"free" if ok else "conflict","owner":L["owner"],"expires_at":int(time.time())+480}
        s.send_response(c);s.end_headers();s.wfile.write((r if isinstance(r,str) else json.dumps(r)).encode())
mode="ok";srv=http.server.ThreadingHTTPServer(("127.0.0.1",0),S);threading.Thread(target=srv.serve_forever,daemon=True).start()
d=pathlib.Path(tempfile.mkdtemp())/"Probe";d.mkdir();U=f"http://127.0.0.1:{srv.server_port}"
def g(*a,cwd=d,**e): return subprocess.run(["git","-c","user.name=x","-c","user.email=x@x",*a],cwd=cwd,capture_output=True,text=True,env={**os.environ,"AREA52_URL":U,**e})
g("init","-q");(d/".git/hooks/pre-commit").write_bytes(H.read_bytes());(d/".git/hooks/pre-commit").chmod(0o755)
n=0;bad=0
def fall(t,want,files,cwd=d,nv=0,**e):
    global n,bad;n+=1
    for f in files:(cwd/f).parent.mkdir(parents=True,exist_ok=True);(cwd/f).write_text(str(n))
    g("add","-A",cwd=cwd);r=g("commit",*["--no-verify"]*nv,"-qm",t,cwd=cwd,**e);ok=(r.returncode==0)==want;bad+=not ok
    print("ok " if ok else "FEHLER",t,"|",r.stderr.strip().replace("\n"," / ")[:170])
    if r.returncode:g("reset","-q","--hard",cwd=cwd);g("clean","-fdq",cwd=cwd)
fall("freie Datei ohne Reservierung",False,["a b/ä.txt"]);assert seen[-1]=={"project":"Probe","paths":["a b/ä.txt"],"lock_id":""},seen[-1]
fall("fremd reservierte Datei",False,["public/app.js"])
fall("eigene Reservierung",True,["public/app.js"],AREA52_LOCK="lock-1")
fall("eigene Reservierung, Datei ausserhalb",False,["public/x","server.blood"],AREA52_LOCK="lock-1")
fall("falsche Kennung",False,["public/y"],AREA52_LOCK="lock-9")
fall("aehnlicher Ordnername",False,["public2/z"],AREA52_LOCK="lock-1")
fall("ueberspringen mit --no-verify",True,["frei"],nv=1)
g("mv","public/app.js","weg.js");fall("Umbenennen aus reserviertem Ordner",False,[])
w=d.parent/"kopie";g("worktree","add","-q",str(w),"-b","zweig");fall("Arbeitskopie zaehlt mit",False,["public/neu"],cwd=w);assert seen[-1]["project"]=="Probe"
fall("450 Dateien, eine ausserhalb",False,[f"public/n{i:03}" for i in range(450)]+["zz.txt"],AREA52_LOCK="lock-1")
fall("450 Dateien, alle reserviert",True,[f"public/n{i:03}" for i in range(450)],AREA52_LOCK="lock-1")
mode="400";fall("Server lehnt Anfrage ab",False,["public/k"],AREA52_LOCK="lock-1")
mode="404";fall("Server kennt Reservierung nicht",True,["public/b"])
mode="html";fall("unlesbare Antwort",False,["public/c"])
fall("Server aus",True,["public/d"],AREA52_URL="http://127.0.0.1:9")
print(n-bad,"von",n);sys.exit(bad)
