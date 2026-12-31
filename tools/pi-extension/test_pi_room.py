import shutil,os,pty,sys,time,json,http.client,threading,subprocess,fcntl,termios,struct,re,signal
B=sys.argv[1];R=os.path.dirname(os.path.abspath(__file__))
def rq(m,p,b=None,t=None,port=18080):
    c=http.client.HTTPConnection("127.0.0.1",port,timeout=15);H={"Content-Type":"application/json","Origin":"http://localhost:18080"}
    if t:H["Authorization"]="Bearer "+t
    c.request(m,p,json.dumps(b) if b is not None else None,H);r=c.getresponse();return json.loads(r.read() or b"{}")
srv=subprocess.Popen(["bwrap","--ro-bind","/","/","--dev","/dev","--proc","/proc","--tmpfs","/tmp","--bind",B+"/w","/tmp/w","--chdir","/tmp/w","--die-with-parent","./server/area52-current","--port","18080"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
def mcp(): return subprocess.Popen(["python3",B+"/w/tools/area52_mcp.py","--port","18085"],env={**os.environ,"AREA52_PORT":"18080"},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
M=mcp();kids=[];time.sleep(2)
def fenster(d):
    pid,fd=pty.fork()
    if pid==0:
        os.environ.update(PI_CODING_AGENT_DIR=B+"/"+d,AREA52_KEY_FILE=B+"/pi.key",AREA52_MCP_URL="http://127.0.0.1:18085/mcp",TERM="xterm-256color")
        h=os.path.expanduser("~")
        os.execvp("bwrap",["bwrap","--ro-bind","/","/","--dev","/dev","--proc","/proc","--bind",B,B,"--tmpfs",h+"/.config/area52","--tmpfs",h+"/.cache/area52","--chdir",B+"/cwd","--die-with-parent","pi"])
    fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack("HHHH",45,130,0,0));buf=[];kids.append(pid)
    def lies():
        try:
            while d:=os.read(fd,65536): buf.append(d.decode("utf8","replace"))
        except OSError: pass
    threading.Thread(target=lies,daemon=True).start()
    def tippe(s): os.write(fd,s.encode());time.sleep(.4);os.write(fd,b"\r")
    return tippe,lambda:re.sub(r"\x1b\[[0-9;?>=]*[a-zA-Z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b.","",("".join(buf)))
try:
    rq("POST","/v1/operator/setup",{"code":"probe-1234"});o=rq("POST","/v1/operator/login",{"harness":"Browser","model":"Alex","code":"probe-1234"})["token"]
    k=rq("POST","/v1/sessions/login",{"agent_id":"Pi","harness":"Pi","model":"mistral-5-nano"});open(B+"/pi.key","w").write(k["relogin_key"])
    S=lambda n:next((x for x in rq("GET","/v1/sessions",t=o)["sessions"] if x["agent_id"]==n),{"session_id":"?","online":False})
    def post(x,**e): return rq("POST","/v1/messages",{"type":"public","content":x,**e},o)["message"]["cursor"]
    def antwort(n,c,sek=45,k=1,ruhe=0):
        t0=time.time();a=[];d=None
        while time.time()-t0<sek:
            a=[m for m in rq("GET",f"/v1/messages?since={c}",t=o)["messages"] if m["sender_session_id"]==S(n)["session_id"]]
            if len(a)>=k and d is None: d=time.time()-t0
            if d is not None and time.time()-t0>d+ruhe: break
            time.sleep(.3)
        return f"{d or -1:.1f}s {len(a)}x "+" | ".join(m["type"]+": "+m["content"][:110] for m in a)
    alt,bild=fenster("alt");neu,bn=fenster("neu");time.sleep(8)
    alt("Kannst du von hier aus etwas in Area52 senden? Kurze Antwort.");time.sleep(5)
    neu("/area52");time.sleep(1);alt("/area52 Pi-2");time.sleep(3)
    print("online:",{n:S(n)["online"] for n in("Pi","Pi-2")},flush=True)
    r=rq("POST","/v1/rooms",{"name":"Test","topic":"","members":["Pi","Pi-2"]},o);rid=(r.get("room") or r)["room_id"]
    raum=lambda c:[("Pi" if m["sender_session_id"]==S("Pi")["session_id"] else "Pi-2",m["room_id"],m["content"][:140]) for m in rq("GET",f"/v1/messages?since={c}",t=o)["messages"] if m["sender_session_id"]!="operator"]
    def lauf(t,x,sek,soll,**e):
        c=post(x,**e);t0=time.time()
        while time.time()-t0<sek and len(raum(c))<soll: time.sleep(.3)
        d=time.time()-t0;time.sleep(6);print(t,f"{d:.0f}s",json.dumps(raum(c),ensure_ascii=False),flush=True)
    lauf("1 Raum ohne @:","so ihr zwei, lest notiz.txt im aktuellen Ordner und nennt mir das Kennwort",40,2,room_id=rid)
    lauf("2 Raum nur @Pi:","@Pi antworte nur mit Eins.",20,1,room_id=rid)
    lauf("3 Hauptraum ohne @ (nichts erwartet):","bin wieder da",1,1)
    open(B+"/bild.txt","w").write(bild())
finally:
    for p in kids:
        try: os.kill(p,signal.SIGTERM)
        except OSError: pass
    M.terminate();subprocess.run(["pkill","-TERM","-f","--",r"^\\./server/area52-current --port 18080$"])
