import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accounts} from '../scripts/accounts.mjs';
import {open} from '../scripts/sqlite.mjs';
import app from '../src/worker.js';
test('permit, RAMS, role boundaries, concurrency, expiry and retained lockout',async()=>{
  const DB=open(),rows=await accounts(),base='https://training.invalid';
  const ids={},cookies={};
  for(const r of rows){
    DB.prepare('INSERT INTO users(username,name,role,salt,hash) VALUES(?,?,?,?,?)').bind(r.username,r.name,r.role,r.salt,r.hash).run();
    ids[r.role]=DB.prepare('SELECT id FROM users WHERE username=?').bind(r.username).first().id;
  }
  const call=(path,role,b,extra={})=>app.fetch(new Request(base+'/api/'+path,{method:b?'POST':'GET',headers:{origin:base,...(b&&!(b instanceof FormData)?{'Content-Type':'application/json'}:{}),cookie:cookies[role]||'',...extra},body:b instanceof FormData?b:b?JSON.stringify(b):undefined}),{DB});
  assert.equal((await call('board')).status,401);
  assert.equal((await call('login',null,{username:'issuer',password:'wrong'})).status,401);
  for(const r of rows){
    const res=await call('login',null,r);assert.equal(res.status,200);cookies[r.role]=res.headers.get('set-cookie').split(';')[0];
  }
  const isolation={discipline:'Electrical',asset:'TRAIN-001',point:'Training point',lock:'Demo lock A',owner:'Alex',proof:'Simulated certificate recorded',retained:true,review:'2029-10-11'};
  assert.equal((await call('isolations','receiver',isolation)).status,403);
  const iso=(await (await call('isolations','issuer',isolation)).json()).id;
  const draft={title:'Training inspection',area:'Example area',location:'Workshop, bay B',asset:'TRAIN-001',receiver:ids.receiver,radio:'Team A',channel:4,lone:true,monitor:'Training desk; scheduled check-in and escalation recorded',activities:['General work'],controls:{'General work':'Training controls reviewed'},expires:new Date(Date.now()+3600000).toISOString(),contractor:'Demo Ltd',isoIds:[iso]};
  assert.equal((await call('permits','issuer',{...draft,channel:2})).status,400);
  assert.equal((await call('permits','issuer',draft,{origin:'https://elsewhere.invalid'})).status,403);
  const created=await call('permits','issuer',draft);assert.equal(created.status,201);
  const {id}=await created.json(),path='permits/'+id;
  const sign=(action,role,version)=>call(path+'/action',role,{action,password:rows.find(r=>r.role===role).password,version,note:'Trial review and condition recorded'});
  assert.equal((await sign('issue','issuer',1)).status,400);
  function pdf(kind,version,content){const f=new FormData();f.set('version',String(version));f.set('kind',kind);f.set('file',new File([content],'test.pdf',{type:'application/pdf'}));return f}
  assert.equal((await call(path+'/doc','issuer',pdf('RAMS',1,'invalid'))).status,400);
  const bytes='%PDF-1.4\nTraining fixture\n%%EOF';
  assert.equal((await call(path+'/doc','issuer',pdf('Supporting PDF',1,bytes))).status,201);
  assert.equal((await sign('issue','issuer',2)).status,400);
  const uploaded=await call(path+'/doc','issuer',pdf('RAMS',2,bytes));assert.equal(uploaded.status,201);
  assert.equal((await call('doc/'+(await uploaded.json()).id,'receiver')).status,403);
  assert.equal((await sign('review','issuer',3)).status,400);
  const safe=readFileSync(new URL('../public/sample-training-rams.pdf',import.meta.url),'utf8');
  const approved=await call(path+'/doc','issuer',pdf('RAMS',3,safe));
  assert.equal(await (await call('doc/'+(await approved.json()).id,'receiver')).text(),safe);
  assert.equal((await sign('review','issuer',4)).status,200);
  const races=await Promise.all([sign('issue','issuer',5),sign('issue','issuer',5)]);
  assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);
  assert.equal((await sign('accept','issuer',6)).status,403);
  assert.equal((await sign('accept','receiver',6)).status,200);
  assert.equal((await sign('close','issuer',7)).status,409);
  assert.equal((await sign('suspend','issuer',7)).status,200);
  assert.equal((await sign('handback','receiver',8)).status,200);
  assert.equal((await sign('close','issuer',9)).status,200);
  const detail=await (await call(path,'supervisor')).json();
  assert.equal(detail.events.length,10);assert.equal(detail.permit.state,'Closed');
  const board=await (await call('board','supervisor')).json();assert.equal(board.isolations[0].id,iso);assert.deepEqual(board.permits[0].isoIds,[iso]);
  assert.equal((await call('permits','issuer',{...draft,expires:'2001-01-01'})).status,400);
  await call('logout','issuer',{});assert.equal((await call('board','issuer')).status,401);DB.raw.close();
});
