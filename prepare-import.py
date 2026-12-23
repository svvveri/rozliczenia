#!/usr/bin/env python3
"""Verify the original ZIP and export all documents to a NEW JSON file; no database or network writes."""
import collections, hashlib, json, os, pathlib, sys, zipfile
if len(sys.argv)!=3: raise SystemExit('Użycie: python3 prepare-import.py rozliczenia-backup.zip import-rozliczenia.json')
if not __debug__: raise SystemExit('Nie uruchamiaj z opcją -O.')
dst=pathlib.Path(sys.argv[2]).expanduser()
if dst.exists(): raise SystemExit('STOP: plik już istnieje. Nie nadpisuję.')
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None, 'uszkodzone ZIP'; names=z.namelist(); assert len(names)==len(set(names)), 'duplikat ścieżek'
    manifest=json.loads(z.read('rozliczenia/MANIFEST.json')); verified=set()
    for r in manifest['pliki']:
        n=r['plik']; n=n if n in names else 'rozliczenia/'+n; b=z.read(n)
        assert len(b)==r['bajty'] and hashlib.sha256(b).hexdigest()==r['sha256'], 'błąd sumy kontrolnej'; verified.add(n)
    assert set(names)-{'rozliczenia/MANIFEST.json'}==verified, 'niezgłoszone pliki'
    records=[]; counts=collections.Counter(); item_count=0; historical=0
    for n in sorted(verified):
        parts=n.split('/')
        if len(parts)!=4 or parts[1]!='db' or not n.endswith('.json'): continue
        c=parts[2]; k=pathlib.PurePosixPath(n).stem; d=json.loads(z.read(n)); counts[c]+=1
        assert c in {'clients','labels','trash','feedback','settings'}
        if c!='settings': assert d.get('id')==k
        if c=='clients':
            for i in d['items']:
                # Exact original fallback: absent/null producer is Veri.
                assert not i.get('producer') or i['producer']=='veri','Inny profil: konieczne uzgodnienie zakresu, nie importuję.'
                item_count+=1;historical+=not i.get('producer')
        if c=='trash' and d['type']=='item': assert not d['data'].get('producer') or d['data']['producer']=='veri'
        if c=='trash' and d['type']=='client': assert all(not x.get('producer') or x['producer']=='veri' for x in d['data']['items'])
        if c=='feedback': assert d.get('profile')=='veri'
        records.append((c,k,json.dumps(d,ensure_ascii=False,separators=(',',':'))))
    assert dict(counts)==manifest['liczba_rekordow'] and item_count==manifest['pozycje_w_clients'],'liczby niezgodne'
    clients={k:json.loads(v) for c,k,v in records if c=='clients'};labels={k for c,k,v in records if c=='labels'}
    assert all(not d.get('labelId') or d['labelId'] in labels for d in clients.values())
    ids=[i['id'] for d in clients.values() for i in d['items']]; assert len(ids)==len(set(ids))
    payload={'format':'rozliczenia-verified-import-v1','documents':[{'collection':c,'id':k,'data':json.loads(v)} for c,k,v in records]}
    fd=os.open(dst,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    with os.fdopen(fd,'w',encoding='utf-8') as f: json.dump(payload,f,ensure_ascii=False,indent=2)
    print('Zweryfikowano',len(verified),'plików,',len(records),'dokumentów,',item_count,'pozycji. Gotowy import:',dst)
