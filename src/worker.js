import {digest,random,passwordHash,hex} from './security.js';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
function demand(ok,message,status=400){if(!ok)throw Object.assign(new Error(message),{status})}
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
const list=async stmt=>(await stmt.all()).results;
const clean=(value,max=500)=>{demand(typeof value==='string'&&value.trim().length>0&&value.length<=max,'Complete the required fields within the length limit.');return value.trim()};
const optional=(v,max)=>v?clean(v,max):'';
const identifier=prefix=>prefix+'-'+crypto.randomUUID().slice(0,13).toUpperCase();
const permitSelect="SELECT p.*,COALESCE((SELECT json_group_array(isolation) FROM dependencies WHERE permit=p.id),'[]') isoIds FROM permits p";
function present(row){
  const {event_actor,event_action,event_note,...p}=row;
  return {...p,activities:JSON.parse(p.activities),controls:JSON.parse(p.controls),isoIds:JSON.parse(p.isoIds),lone:!!p.lone};
}
function visible(user,p){return user.role==='supervisor'||p.issuer===user.id||p.receiver===user.id}
async function consume(db,key,limit,ms){
  const now=Date.now();
  const row=await db.prepare('INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN until<=? THEN 1 ELSE n+1 END,until=CASE WHEN until<=? THEN excluded.until ELSE until END RETURNING n').bind(key,now+ms,now,now).first();
  demand(row.n<=limit,'Too many attempts. Try again later.',429);
}
async function verify(db,user,password,ip){
  await consume(db,'verify:'+ip,80,900000);
  demand(typeof password==='string'&&password.length<=256,'Enter your password.');
  const result=await passwordHash(password,user?.salt??'missing-account-dummy-salt');
  let diff=0; const expected=user?.hash??'0'.repeat(64);
  for(let i=0;i<64;i++)diff|=result.charCodeAt(i)^expected.charCodeAt(i);
  demand(user&&diff===0,'Username or password was incorrect.',401);
}
async function limitedBody(req,limit){
  demand(Number(req.headers.get('Content-Length')||0)<=limit,'Request too large.',413);
  const reader=req.body?.getReader();demand(reader,'Request body required.');
  const chunks=[];let length=0;
  while(true){
    const {done,value}=await reader.read();if(done)break;
    length+=value.byteLength;
    if(length>limit){await reader.cancel();demand(false,'Request too large.',413)}
    chunks.push(value);
  }
  const bytes=new Uint8Array(length);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  return bytes;
}
async function api(req,env,url){
  const db=env.DB,q=(sql,...values)=>db.prepare(sql).bind(...values);
  const path=url.pathname,method=req.method;
  const ip=req.headers.get('CF-Connecting-IP')||'local';
  const cookie=req.headers.get('Cookie')?.match(/(?:^|;\s*)permit_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  const session=cookie?await digest(cookie):'';
  const user=session?await q('SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token=? AND s.until>?',session,Date.now()).first():null;
  const who=u=>({id:u.id,name:u.name,role:u.role});
  const cookieFlags='; HttpOnly; SameSite=Strict; Path=/'+(url.protocol==='https:'?'; Secure':'');
  let b={};
  if(method==='POST'){
    demand(req.headers.get('Origin')===url.origin,'Request origin rejected.',403);
    if(!path.endsWith('/doc')){
      demand(req.headers.get('Content-Type')?.includes('application/json'),'JSON required.',415);
      const raw=new TextDecoder().decode(await limitedBody(req,96000));
      try{b=JSON.parse(raw)}catch{demand(false,'Invalid JSON.')}
      demand(b&&typeof b==='object'&&!Array.isArray(b),'Invalid request.');
    }
  }
  if(path==='/api/me'&&method==='GET')return json({user:user?who(user):null});
  if(path==='/api/login'&&method==='POST'){
    const username=clean(b.username,100).toLowerCase();
    await consume(db,'login:'+await digest(username),20,900000);
    const account=await q('SELECT * FROM users WHERE username=?',username).first();
    await verify(db,account,b.password,ip);
    const token=random();
    await db.batch([q('DELETE FROM sessions WHERE token=? OR until<=?',session,Date.now()),q('INSERT INTO sessions VALUES(?,?,?)',await digest(token),account.id,Date.now()+8*3600000)]);
    return json({user:who(account)},200,{'Set-Cookie':'permit_session='+token+cookieFlags+'; Max-Age=28800'});
  }
  demand(user,'Please sign in.',401);
  if(method==='POST'&&path==='/api/logout'){
    await q('DELETE FROM sessions WHERE token=?',session).run();return json({ok:true},200,{'Set-Cookie':'permit_session='+cookieFlags+'; Max-Age=0'});
  }
  if(method==='GET'&&path==='/api/board'){
    const permits=await list(q(permitSelect+" WHERE ?='supervisor' OR issuer=? OR receiver=? ORDER BY p.rowid DESC",user.role,user.id,user.id));
    return json({permits:permits.map(present),isolations:await list(q('SELECT * FROM isolations ORDER BY rowid DESC')),users:await list(q('SELECT id,name,role FROM users ORDER BY name'))});
  }
  if(path==='/api/isolations'&&method==='POST'){
    demand(user.role==='issuer','Issuer access required.',403);
    demand(['Mechanical','Electrical','Process'].includes(b.discipline),'Choose an isolation discipline.');
    demand(Number.isFinite(Date.parse(b.review)),'Enter a review date.');
    const id=identifier('ISO');
    await q('INSERT INTO isolations VALUES(?,?,?,?,?,?,?,?,?,?)',id,b.discipline,clean(b.asset),clean(b.point),clean(b.lock),clean(b.owner),clean(b.proof,3000),clean(b.review,40),b.retained?1:0,user.id).run();
    return json({id},201);
  }
  if(path==='/api/permits'&&method==='POST'){
    demand(user.role==='issuer','Issuer access required.',403);
    const receiver=await q("SELECT id FROM users WHERE id=? AND role='receiver'",Number(b.receiver)||0).first();demand(receiver,'Choose a named receiver.');
    const acts=b.activities;
    demand(Array.isArray(acts)&&acts.length&&acts.length<=4&&acts.every(a=>['Hot work','Work at height','Confined space','General work'].includes(a)),'Select valid work activities.');
    const controls=Object.fromEntries(acts.map(a=>[a,clean(b.controls?.[a],3000)]));
    const channel=Number(b.channel);demand(Number.isInteger(channel)&&channel>0&&channel<=999,'Enter a valid radio channel.');
    demand(!b.lone||(channel===4&&optional(b.monitor,1500)&&!acts.includes('Confined space')),'Lone work requires channel 4 and monitoring details. Confined-space entry requires a team.');
    demand(Date.parse(b.expires)>Date.now(),'Validity must end in the future.');
    const ids=b.isoIds??[];demand(Array.isArray(ids)&&ids.length<=30&&ids.every(x=>typeof x==='string'),'Invalid isolation selection.');
    const id=identifier('PTW');
    const insert=q('INSERT INTO permits(id,title,area,location,asset,issuer,receiver,contractor,radio,channel,lone,monitor,activities,controls,expires,event_actor,event_action,event_note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,clean(b.title),clean(b.area),clean(b.location),optional(b.asset,200),user.id,receiver.id,optional(b.contractor,250),clean(b.radio),channel,b.lone?1:0,optional(b.monitor,1500),JSON.stringify(acts),JSON.stringify(controls),new Date(b.expires).toISOString(),user.id,'Draft created','');
    for(const iso of new Set(ids))demand(await q('SELECT id FROM isolations WHERE id=?',iso).first(),'Unknown isolation.');
    await db.batch([insert,...Array.from(new Set(ids),iso=>q('INSERT INTO dependencies VALUES(?,?)',id,iso))]);return json({id},201);
  }
  const download=path.match(/^\/api\/doc\/([^/]+)$/);
  if(download&&method==='GET'){
    const d=await q('SELECT d.*,p.issuer,p.receiver FROM documents d JOIN permits p ON p.id=d.permit WHERE d.id=?',download[1]).first();
    demand(d&&visible(user,d),'Document unavailable.',404);
    demand(await q('SELECT 1 FROM cleared_files WHERE sha256=?',d.sha256).first(),'Document quarantined pending offline screening.',403);
    return new Response(new Uint8Array(d.bytes),{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(d.name)}});
  }
  const route=path.match(/^\/api\/permits\/([^/]+)(?:\/(action|doc))?$/);
  demand(route,'Route unavailable.',404);
  const p=await q(permitSelect+' WHERE p.id=?',route[1]).first();
  demand(p&&visible(user,p),'Permit unavailable.',404);
  if(method==='GET'&&!route[2])return json({permit:present(p),events:await list(q('SELECT e.action,e.at,e.note,e.version,u.name actor FROM events e JOIN users u ON u.id=e.actor WHERE permit=? ORDER BY e.id',p.id)),documents:await list(q("SELECT id,kind,name,revision,CASE WHEN sha256 IN (SELECT sha256 FROM cleared_files) THEN 'Cleared' ELSE 'Quarantined' END screening FROM documents WHERE permit=? ORDER BY revision DESC",p.id))});
  demand(method==='POST','Method unavailable.',405);
  if(route[2]==='doc'){
    demand(user.id===p.issuer&&p.state==='Draft','Only the draft issuer can attach documents.',403);
    demand(Number(req.headers.get('Content-Length')||0)<=600000,'PDF limit is 512 KiB.',413);
    const buffer=await limitedBody(req,600000);
    const form=await new Response(buffer,{headers:{'Content-Type':req.headers.get('Content-Type')||''}}).formData();
    demand(Number(form.get('version'))===p.version,'Permit changed. Refresh and retry.',409);
    const kind=form.get('kind'),file=form.get('file');demand(['RAMS','Supporting PDF'].includes(kind)&&typeof file?.arrayBuffer==='function','Select a PDF.');
    demand(file.size<=524288,'PDF limit is 512 KiB.',413);
    const bytes=await file.arrayBuffer(),raw=new Uint8Array(bytes),decode=new TextDecoder();
    demand(/\.pdf$/i.test(file.name)&&decode.decode(raw.slice(0,5))==='%PDF-'&&decode.decode(raw.slice(-1024)).includes('%%EOF'),'Invalid PDF.');
    const id=identifier('DOC'),name=clean(file.name,200);
    const result=await db.batch([q("UPDATE permits SET version=version+1,rams=?,event_actor=?,event_action='PDF attached',event_note=? WHERE id=? AND version=?",kind==='RAMS'?'Awaiting review':p.rams,user.id,kind+' '+id+' '+name,p.id,p.version),q('INSERT INTO documents SELECT ?,?,?,?,?,?,? WHERE changes()=1',id,p.id,kind,name,bytes,hex(await crypto.subtle.digest('SHA-256',bytes)),p.version+1)]);
    demand(result[0].meta.changes===1,'Permit changed. Refresh and retry.',409);
    return json({id},201);
  }
  demand(route[2]==='action','Route unavailable.',404);
  const transitions={
    issue:[['Draft'],'issuer','Issued'],accept:[['Issued'],'receiver','Active'],suspend:[['Active'],'either','Suspended'],handback:[['Active','Suspended','Issued'],'receiver','Handback'],close:[['Handback'],'issuer','Closed'],review:[['Draft'],'issuer','Draft'],reject:[['Draft'],'issuer','Draft']
  };
  const t=Object.hasOwn(transitions,b.action)?transitions[b.action]:null;demand(t,'Unknown action.');
  demand(t[1]==='either'?[p.issuer,p.receiver].includes(user.id):user.id===p[t[1]],'Only the assigned signatory can do this.',403);
  demand(p.version===Number(b.version)&&t[0].includes(p.state),'State or revision changed. Refresh the record.',409);
  if(['issue','accept'].includes(b.action)){
    demand(Date.parse(p.expires)>Date.now(),'Permit expired.');
    demand(!p.contractor||p.rams==='Accepted','The contractor RAMS must be reviewed and accepted.');
    demand(!p.lone||p.channel===4,'Lone workers must use channel 4.');
  }
  if(b.action==='review')demand(await q("SELECT 1 FROM cleared_files WHERE sha256=(SELECT sha256 FROM documents WHERE permit=? AND kind='RAMS' ORDER BY revision DESC LIMIT 1)",p.id).first(),'Latest RAMS is quarantined pending offline screening.');
  let rams=p.rams;
  if(['review','reject'].includes(b.action)){demand(rams==='Awaiting review','Upload a RAMS revision first.');rams=b.action==='review'?'Accepted':'Rejected'}
  const note=['handback','close','suspend','review','reject'].includes(b.action)?clean(b.note,3000):optional(b.note,3000);
  await verify(db,user,b.password,ip);
  const result=await q('UPDATE permits SET state=?,rams=?,version=version+1,event_actor=?,event_action=?,event_note=? WHERE id=? AND version=?',t[2],rams,user.id,b.action,note,p.id,p.version).run();
  demand(result.meta.changes===1,'Permit changed. Refresh and retry.',409);
  return json({ok:true});
}
export default {async fetch(req,env){
  try{
    const url=new URL(req.url);
    if(url.pathname.startsWith('/api/'))return await api(req,env,url);
    const asset=await env.ASSETS.fetch(req);const res=new Response(asset.body,asset);
    for(const [name,value] of Object.entries(headers))res.headers.set(name,value);
    return res;
  }catch(error){return json({error:error.status?error.message:'Unable to complete the request.'},error.status||500)}
}};
