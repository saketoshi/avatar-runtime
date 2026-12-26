import {DatabaseSync} from 'node:sqlite';
const [,,f,mode]=process.argv;const d=new DatabaseSync(f);
d.exec("PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS ev(seq INTEGER PRIMARY KEY,idem TEXT UNIQUE,body TEXT);CREATE TABLE IF NOT EXISTS st(k INTEGER PRIMARY KEY,n INTEGER)");
d.exec("INSERT OR IGNORE INTO st VALUES(1,0)");
if(mode==='check'){const c=d.prepare("select count(*) c,max(seq) m from ev").get(),s=d.prepare("select n from st").get();console.log(c.c,c.m,s.n,c.c===c.m&&c.c===s.n?'OK':'BAD',d.prepare("pragma integrity_check").get().integrity_check);process.exit()}
const i=d.prepare("INSERT INTO ev(idem,body) VALUES(?,?)"),u=d.prepare("UPDATE st SET n=n+1");
let n=d.prepare("select count(*) c from ev").get().c;const N=mode==='bench'?2000:1e9;const t=[];
while(n<N){const a=performance.now();d.exec("BEGIN IMMEDIATE");i.run('k'+(++n),'x'.repeat(1000));u.run();d.exec("COMMIT");t.push(performance.now()-a)}
t.sort((a,b)=>a-b);console.log('p50',t[t.length>>1].toFixed(3),'p99',t[Math.floor(t.length*.99)].toFixed(3),'ms');
