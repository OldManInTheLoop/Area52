#!/usr/bin/env python3
"""Opt-in continuation for a single Codex thread with a local Area52 installation."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile

STATE = Path.home()/".local/state/area52"
BINDINGS = STATE/"codex-receive"
RESUME = Path(os.environ.get("AREA52_RESUME_DIR") or STATE/"mcp")
DATA = Path(os.environ.get("AREA52_DATA_DIR") or Path(__file__).resolve().parents[1]/"data")
STOP = re.compile(r"(?i)(?:bitte[ ,]+)?stopp?(?:[ ,]+bitte)?[.!,…]*")
NAME = re.compile(r"[A-Za-z0-9_.-]{1,64}")

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def path_for(thread):
    return BINDINGS/(digest(thread)+".json")

def checkpoint(name):
    p = RESUME/(digest(name.lower())+".json")
    rec = json.loads(p.read_text())["data"]
    if rec["name"].lower()!=name.lower() or rec.get("superseded"):
        raise ValueError("Diese Anmeldung ist nicht mehr aktiv.")
    return rec

def save(path, binding):
    path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as f:
        json.dump(binding, f)
    os.replace(f.name,path)

def enable(thread,name):
    if not thread or not NAME.fullmatch(name):
        raise ValueError("Fensterkennung und gültiger Area52-Name erforderlich.")
    rec=checkpoint(name)
    chat=json.loads((DATA/"area52.json").read_text())
    save(path_for(thread),dict(name=name,session=rec["session_id"],generation=digest(rec["resume_id"]),
                               window=rec.get("client_digest"),start=chat["next_cursor"]-1))

def stop_text(text,name):
    text=text.strip()
    addressed=re.match(r"@([\w.-]+)[,:]?\s+",text)
    if addressed:
        if addressed[1].lower() not in (name.lower(),"team","alle","all"):
            return False
        text=text[addressed.end():]
    return bool(STOP.fullmatch(text.strip()))

def operator_stopped(binding):
    chat=json.loads((DATA/"area52.json").read_text())
    rooms=DATA/"area52_rooms.json"
    memberships={r["room_id"] for r in (json.loads(rooms.read_text())["rooms"] if rooms.exists() else [])
                 if binding["name"].lower() in [n.lower() for n in r["members"]]}
    for message in reversed(chat["messages"]):
        if message["cursor"]<=binding["start"]:break
        if message["sender_session_id"]!="operator" or message.get("deleted"):continue
        text="\n".join(line for line in message["content"].splitlines() if not line.lstrip().startswith(">")).strip()
        if not stop_text(text,binding["name"]):continue
        if message.get("message_type")=="direct":
            if message.get("recipient_session_id")!=binding["session"]:continue
        else:
            room=message.get("room_id","room-1")
            if room!="room-1" and room not in memberships:continue
            if room=="room-1" and memberships and not re.match(r"(?i)^\s*@"+re.escape(binding["name"])+r"[:,]?\s",text):continue
        return True
    return False

def hook(event):
    thread=event.get("session_id")
    if not thread or event.get("agent_id"):return {}
    path=path_for(thread)
    if not path.is_file():return {}
    binding=json.loads(path.read_text())
    action=event.get("hook_event_name")
    name=binding["name"]
    if not NAME.fullmatch(name):return {}
    if action=="Interrupt":
        binding["paused"]=True
        save(path,binding)
        return {}
    if action=="UserPromptSubmit":
        if stop_text(event.get("prompt",""),name):
            path.unlink(missing_ok=True)
        elif binding.pop("paused",False):
            binding.pop("last",None)
            save(path,binding)
        return {}
    if binding.get("paused"):return {}
    if action=="PostToolUse":
        tool=event.get("tool_name")
        if tool not in ("mcp__area52__area52_join","mcp__area52__area52_wait"):return {}
        result=event.get("tool_response") or {}
        if not isinstance(result,dict) or result.get("isError"):return {}
        data=result.get("structuredContent") or result.get("structured_content")
        if not data and result.get("content"):
            data=json.loads(result["content"][0]["text"])
        if not isinstance(data,dict):return {}
        if tool.endswith("_join") and data.get("ok") is True:
            actual=data.get("name")
            if not isinstance(actual,str) or actual.lower()!=name.lower():return {}
            rec=checkpoint(actual)
            if (data.get("session_id")==rec["session_id"]
                and data.get("fenster_code")==digest(rec["resume_id"])):
                enable(thread,actual)
        elif (tool.endswith("_wait") and data.get("status") in ("timeout","message")
              and (event.get("tool_input") or {}).get("for_name")==name):
            binding.pop("last",None)
            save(path,binding)
        return {}
    if action!="Stop":return {}
    rec=checkpoint(name)
    changed = digest(rec["resume_id"])!=binding["generation"]
    same_window = binding.get("window") and binding["window"]==rec.get("client_digest")
    if (rec["session_id"]!=binding["session"] or (changed and not same_window)
        or operator_stopped(binding)):
        path.unlink(missing_ok=True)
        return {}
    if changed:
        binding["generation"]=digest(rec["resume_id"])
        binding.pop("last",None)
    progress=[rec.get(k) for k in ("last_wait_ns","last_use","cursor","last_wait_cursor","read_cursor")]
    if binding.get("last")==progress:
        return {"systemMessage":"Area52 konnte keinen neuen Empfang bestätigen. Keine weitere automatische Fortsetzung."}
    binding["last"]=progress
    save(path,binding)
    return {"decision":"block","reason":(
        f'Der laufende Area52-Empfang für {name} ist noch aktiv. Falls der Operator Stopp gesagt hat, beende ihn. '
        f'Sonst rufe jetzt area52_wait(for_name="{name}",only_for_me=true,timeout_s=100) direkt auf. '
        'Nach jeder Nachricht und jedem Timeout erneut warten, ohne Zähler und ohne Hintergrundprozess. '
        'Bleibe im zugewiesenen Raum. Keine zweite Anmeldung starten.')}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=("on","off","hook"))
    parser.add_argument("--thread",default=os.environ.get("CODEX_THREAD_ID"))
    parser.add_argument("--name",default="")
    args=parser.parse_args()
    if args.mode=="hook":
        try:result=hook(json.load(sys.stdin))
        except (OSError,ValueError,KeyError,IndexError,TypeError,AttributeError):result={}
        print(json.dumps(result))
    elif not args.thread:parser.error("CODEX_THREAD_ID oder --thread fehlt")
    elif args.mode=="on":enable(args.thread,args.name)
    else:path_for(args.thread).unlink(missing_ok=True)

if __name__=="__main__":main()
