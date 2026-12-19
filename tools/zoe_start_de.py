"""Nur lokaler Adapter. Keine Browseraufrufe und kein Versand."""
import json,re,sqlite3
from datetime import datetime,timezone
from contextlib import closing

def valid(j,now):
    if not isinstance(j,dict) or j.get('market')!='DE':return False
    for field,pattern in [('room_id',r'[0-9]{1,32}'),('sec_uid',r'[A-Za-z0-9_.-]{1,128}'),('handle',r'[a-z0-9._]{1,64}')]:
        if not isinstance(j.get(field),str) or not re.fullmatch(pattern,j[field]):return False
    key=json.dumps(['live-start','DE',j['sec_uid'],j['room_id']],separators=(',',':'))
    return (j.get('key')==key and type(j.get('observedAt')) is int and type(j.get('since')) is int
            and 0<j['since']<=j['observedAt']<=now and now-j['observedAt']<360000)

def candidates(reply,now):
    part=reply.get('live_start_de') if isinstance(reply,dict) and reply.get('ok') is True else None
    if not isinstance(part,dict) or part.get('state')!='ok':return []
    jobs=part.get('jobs')
    if not isinstance(jobs,list) or len(jobs)>1000 or not all(valid(j,now) for j in jobs):return []
    if any(len({j[field] for j in jobs})!=len(jobs) for field in ('room_id','handle','sec_uid')):return []
    return jobs

def reserve(db,reply,now,budget,allowed,verified):
    # db: same absolute local SQLite file for all instances. Never place on Drive.
    # verified is an up-to-date set of (sec_uid,handle,room_id) after local
    # master, feed, own/exclusions and pending manual requests have been checked.
    if allowed is not True or type(budget) is not int or budget<1 or not isinstance(verified,set):return []
    jobs=candidates(reply,now)
    if not jobs:return []
    out=[]
    with closing(sqlite3.connect(db,timeout=3)) as c, c:
        c.execute('PRAGMA synchronous=FULL')
        c.execute('BEGIN IMMEDIATE')
        c.execute('CREATE TABLE IF NOT EXISTS zoe_claim(k TEXT PRIMARY KEY, at_ms INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0)')
        for j in jobs:
            if (j['sec_uid'],j['handle'],j['room_id']) not in verified:continue
            if c.execute('INSERT OR IGNORE INTO zoe_claim(k,at_ms) VALUES(?,?)',(j['key'],now)).rowcount==1:out.append(j.copy())
            if len(out)>=min(40,budget):break
    return out

def current(j,reply,now,allowed,verified):
    if allowed is not True or not valid(j,now) or not isinstance(verified,set): return False
    if (j['sec_uid'],j['handle'],j['room_id']) not in verified:return False
    return any(k['key']==j['key'] and k['handle']==j['handle'] and k['observedAt']>=j['observedAt']
               for k in candidates(reply,now))

def finish(db,j,answer,reply,now,allowed,verified):
    # answer must use identity independently verified at the source.
    # No numeric codes. Only unambiguous rows correlated to this exact request.
    if not current(j,reply,now,allowed,verified) or not isinstance(answer,dict):return None
    if any(answer.get(k)!=j[k] for k in ('key','market','room_id','sec_uid','handle')):return None
    at=answer.get('at')
    if type(at) is not int or not j['observedAt']<=at<=now or now-at>=300000:return None
    # GELB 1 (Codex P2): Antwort muss nach dem aktuell bekannten Sitzungsstart liegen.
    # Ein neuerer Auftrag derselben Identitaet kann einen spaeteren since tragen.
    starts=[k['since'] for k in candidates(reply,now) if k['key']==j['key']]
    if not starts or at<max(starts+[j['since']]):return None
    if answer.get('verified') is not True:return None
    if answer.get('status')=='Verfügbar' and answer.get('kind') in ('Regular','Premium'):result='eligible'
    elif answer.get('status') in ('Unzulässig','Region nicht unterstützt','Nicht verfügbar') and not answer.get('kind'):result='not_eligible'
    else:return None
    with closing(sqlite3.connect(db,timeout=3)) as c,c:
        if c.execute('UPDATE zoe_claim SET done=1 WHERE k=? AND at_ms<=? AND done=0',(j['key'],at)).rowcount!=1:return None
    return dict(market='DE',creator_id=j['sec_uid'],handle=j['handle'],room_id=j['room_id'],
                result=result,source='backstage_de',checked_at=datetime.fromtimestamp(at/1000,timezone.utc).isoformat(timespec='milliseconds'))
