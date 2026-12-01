'use strict';
const $ = id => document.getElementById(id);
const text = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'}) : '—'; };
const todayUK = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const ref = id => String(id);
const expired = p => !['Closed','Draft'].includes(p.state) && new Date(p.expires)<=new Date();
const tag = s => '<span class="tag '+text(String(s).split(' ')[0].toLowerCase())+'">'+text(s)+'</span>';
const opts = items => items.map(([v,n])=>'<option value="'+text(v)+'">'+text(n)+'</option>').join('');
const input = (name,label,type='text',required=true,extra='')=>'<label>'+text(label)+'<input name="'+text(name)+'" type="'+type+'" '+(required?'required ':'')+extra+'></label>';
const areaInput = (name,label,extra='')=>'<label class="wide">'+text(label)+'<textarea required name="'+text(name)+'" '+extra+'></textarea></label>';
const check = (name,value,label)=>'<label class="check"><input type="checkbox" name="'+text(name)+'" value="'+text(value)+'">'+text(label)+'</label>';
const actions = {'issue':'Sign to issue','accept':'Sign to accept','suspend':'Suspend permit','handback':'Sign handback','close':'Sign to close','review':'Accept RAMS','reject':'Reject RAMS'};
const next = {Draft:'Issuer to sign',Issued:'Receiver to accept',Active:'Receiver to hand back',Suspended:'Resolve suspension or hand back',Handback:'Issuer to close',Closed:'Complete'};
const activities=['Hot work','Work at height','Confined space','General work'];
const prompts={'Hot work':'Ignition source, combustible controls, gas tests and fire watch','Work at height':'Access, fall prevention, falling objects and rescue','Confined space':'Entry justification, atmosphere checks, occupants, attendant, communications and rescue','General work':'Scope, hazards and agreed controls'};
let user=null,board={permits:[],isolations:[],users:[]},view='permits',current=null,refreshed=0,requestSequence=0;
let permitFilters={search:'',state:'Outstanding',area:'',person:'',lone:''},isoFilters={search:'',retained:''};
const person=id=>board.users.find(u=>String(u.id)===String(id))?.name || String(id??'—');
const err=(box,e)=>{let p=box.querySelector('.error');if(!p){p=document.createElement('p');p.className='error';p.setAttribute('role','alert');box.prepend(p);}p.textContent=e.message;p.focus?.();};
async function api(path,data){
 const options={credentials:'same-origin',headers:{'Accept':'application/json'},cache:'no-store'};
 if(data!==undefined){options.method='POST';if(data instanceof FormData)options.body=data;else{options.headers['Content-Type']='application/json';options.body=JSON.stringify(data);}}
 const r=await fetch('/api/'+path,options);
 let body;try{body=await r.json();}catch{throw Error('The permit service could not return a record. Check the connection and try again.');}
 if(!r.ok){if(r.status===401 && path!=='login' && !path.endsWith('/action')){user=null;showLogin();}throw Error(body.error||body.message||'The request could not be completed.');}
 return body;
}
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').hidden=true,3500);}
function modal(title,inner,submit){
 $('modal-title').textContent=title;$('modal-body').innerHTML='<form class="stack" id="modal-form">'+inner+'</form>';
 $('dialog').showModal();const f=$('modal-form');f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('[type=submit]');b.disabled=true;try{await submit(new FormData(f));}catch(ex){err(f,ex);}finally{b.disabled=false;}};
}
$('dismiss').onclick=()=>$('dialog').close();
const submitButton=label=>'<div class="foot"><button class="primary" type="submit">'+text(label)+'</button></div>';
function showLogin(){
 if($('dialog').open)$('dialog').close();$('account').replaceChildren();current=null;requestSequence++;
 $('main').innerHTML='<div class="login"><section class="identity"><div class="kicker">Control of work</div><h1>Permit desk</h1><p>Use this training workspace to practise permit issue, acceptance and handback.</p></section><section class="login-form"><h2>Sign in</h2><form id="login" class="stack">'+input('username','Username','text',true,'autocomplete="username" autocapitalize="none"')+input('password','Password','password',true,'autocomplete="current-password"')+'<button class="primary" type="submit">Sign in</button></form></section></div>';
 $('login').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('button');b.disabled=true;try{await api('login',Object.fromEntries(new FormData(f)));await init();}catch(x){err(f,x);}finally{b.disabled=false;}};
}
async function init(){
 try{user=(await api('me')).user;if(!user){showLogin();return;}$('account').innerHTML='<span class="who">'+text(user.name)+' · '+text(user.role)+'</span><button id="signout" class="textbutton">Sign out</button>';
 $('signout').onclick=async()=>{try{await api('logout',{});user=null;board={users:[],permits:[],isolations:[]};view='permits';current=null;showLogin();}catch(e){toast(e.message);}};
 await refresh();
 }catch(e){$('main').innerHTML='<div class="error" role="alert">'+text(e.message)+'</div><button class="secondary" id="retry">Retry connection</button>';$('retry').onclick=init;}
}
async function refresh(){
 const seq=++requestSequence;const data=await api('board');if(seq!==requestSequence)return;board=data;refreshed=Date.now();if(current!==null){await detail(current);return;}renderBoard();
}
function stat(label,value){return '<div class="metric"><span>'+text(label)+'</span><b>'+value+'</b></div>';}
function renderBoard(){
 current=null;const permits=board.permits,isos=board.isolations;
 $('main').innerHTML='<div class="top"><div><h1>Permit desk</h1><p class="sub">Work permits and isolation records</p></div>'+(user.role==='issuer'?'<button class="primary" id="new">＋ '+(view==='permits'?'New permit':'Record isolation')+'</button>':'')+'</div><div class="hero-grid">'+stat('Outstanding permits',permits.filter(p=>p.state!=='Closed').length)+stat('Active permits',permits.filter(p=>p.state==='Active'&&!expired(p)).length)+stat('Awaiting handback acceptance',permits.filter(p=>p.state==='Handback').length)+stat('Retained isolations',isos.filter(i=>Number(i.retained)).length)+'</div><nav class="tabs" aria-label="Registers"><button id="permits" '+(view==='permits'?'aria-current="page"':'')+'>Permit register</button><button id="isos" '+(view==='isos'?'aria-current="page"':'')+'>Isolation register</button></nav><div id="fresh"></div><section class="panel"><div class="section-head"><h2>'+(view==='permits'?'Permit register':'Isolation register')+'</h2><div><span class="meta">Updated '+text(date(refreshed))+' UK</span> <button class="textbutton" id="refresh">Refresh</button></div></div><div class="filters" id="filters"></div><div class="table-wrap" id="results"></div></section>';
 $('permits').onclick=()=>{view='permits';renderBoard();};$('isos').onclick=()=>{view='isos';renderBoard();};$('refresh').onclick=()=>refresh().catch(e=>err($('fresh'),e));if($('new'))$('new').onclick=view==='permits'?newPermit:newIso;
 const sel=(name,label,choices)=>'<label>'+label+'<select id="f-'+name+'" data-filter="'+name+'">'+opts(choices)+'</select></label>';
 const search='<label>Search<input type="search" id="f-search" data-filter="search" placeholder="'+(view==='permits'?'Permit, location, team or radio':'Asset, lock or custodian')+'"></label>';
 $('filters').innerHTML=search+(view==='permits'?sel('state','Status',['Outstanding','All','Draft','Issued','Active','Suspended','Handback','Expired','Closed'].map(s=>[s,s]))+
 sel('area','Area',[['','All areas'],...Array.from(new Set(permits.map(p=>p.area))).sort().map(a=>[a,a])])+sel('person','Person',[['','All people'],...board.users.map(u=>[u.id,u.name])])+sel('lone','Working arrangement',[['','All arrangements'],['yes','Lone worker'],['no','Work party']]):sel('retained','Retention',[['','All isolations'],['yes','Retained only'],['no','Standard only']]));
 const filters=view==='permits'?permitFilters:isoFilters;for(const field of $('filters').querySelectorAll('[data-filter]')){field.value=filters[field.dataset.filter];field.oninput=()=>{filters[field.dataset.filter]=field.value;rows();};}rows();stale();
}
function stale(){if(!$('fresh'))return;if(Date.now()-refreshed>90000)$('fresh').innerHTML='<p class="warning">Board data is over 90 seconds old. Refresh before using it for a handover exercise.</p>';}
setInterval(stale,15000);
function table(head,rows,empty){return rows.length?'<table><thead><tr>'+head.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>':'<p class="empty">'+text(empty)+'</p>';}
function rows(){
 if(view==='isos'){const f=isoFilters;const matches=board.isolations.filter(i=>(!f.retained||(Number(i.retained)?'yes':'no')===f.retained)&&[i.discipline,i.asset,i.lock,i.point,i.owner].join(' ').toLowerCase().includes(f.search.trim().toLowerCase()));
 $('results').innerHTML=table(['Boundary','Asset / point','Lock / tag','Custodian','Review','Linked permits'],matches.map(i=>'<tr><td><b>'+text(i.discipline)+'</b><small>'+text(i.id)+(Number(i.retained)?' · Retained':'')+'</small></td><td>'+text(i.asset)+'<small>'+text(i.point)+'</small></td><td>'+text(i.lock)+'</td><td>'+text(i.owner)+'</td><td>'+text(i.review)+(i.review && i.review.slice(0,10)<todayUK()?'<small>Review overdue</small>':'')+'</td><td>'+board.permits.filter(p=>p.isoIds?.some(id=>String(id)===String(i.id))).map(p=>'<button class="table-link" data-open="'+text(p.id)+'">'+text(ref(p.id))+'</button>').join(' ')+'</td></tr>'),'No matching isolation records.');}
 else{const f=permitFilters, matches=board.permits.filter(p=>{
 const matchState=f.state==='Outstanding'?p.state!=='Closed':f.state==='All'||(f.state==='Expired'?expired(p):p.state===f.state && (f.state!=='Active'||!expired(p)));
 return matchState&&(!f.area||p.area===f.area)&&(!f.person||[String(p.issuer),String(p.receiver)].includes(f.person))&&(!f.lone||(Number(p.lone)?'yes':'no')===f.lone)&&[ref(p.id),p.title,p.area,p.location,p.asset,p.contractor,person(p.issuer),person(p.receiver),p.radio,...p.activities].join(' ').toLowerCase().includes(f.search.trim().toLowerCase());});
 $('results').innerHTML=table(['Permit / activity','Work location','Permit holders','Status / next action','Radio / valid until'],matches.map(p=>'<tr><td><button class="table-link" data-open="'+text(p.id)+'">'+text(p.title)+'</button><small>'+text(ref(p.id))+' · '+text(p.activities.join(', '))+'</small></td><td>'+text(p.area)+'<small>'+text([p.location,p.asset].filter(Boolean).join(' · '))+'</small></td><td>'+text(person(p.receiver))+'<small>Issuer · '+text(person(p.issuer))+'</small><small>'+text(p.contractor)+'</small></td><td>'+tag(expired(p)?'Expired':p.state)+'<small>'+text(expired(p)?'Expired · '+p.state:next[p.state])+'</small>'+(p.contractor&&p.rams!=='Accepted'?'<small>RAMS · '+text(p.rams)+'</small>':'')+'</td><td>'+text(p.radio)+' · Ch '+text(p.channel)+'<small>'+text(date(p.expires))+' UK'+(Number(p.lone)?' · Lone worker':'')+'</small></td></tr>'),'No matching permits.');}
 for(const b of $('results').querySelectorAll('[data-open]'))b.onclick=()=>detail(b.dataset.open).catch(e=>toast(e.message));
}
function newPermit(){
 const receivers=board.users.filter(u=>u.role==='receiver');
 const links=board.isolations.map(i=>check('isoIds',i.id,i.discipline+' · '+i.asset+' · '+i.point+' · '+i.lock)).join('');
 modal('New permit','<fieldset class="stack"><legend>Contractor RAMS</legend>'+input('contractor','Contractor company, if applicable','text',false,'maxlength="250"')+'<p class="warning" id="rams-note" hidden></p></fieldset><div class="fields">'+input('title','Job title','text',true,'maxlength="500"')+'<label>Named receiver<select required name="receiver">'+opts([['','Select person'],...receivers.map(u=>[u.id,u.name])])+'</select></label>'+input('area','Site area')+input('location','Exact work location')+input('asset','Asset tag, if applicable','text',false,'maxlength="200"')+input('expires','Valid until (your device time)','datetime-local')+'</div><fieldset class="stack"><legend>Activities and controls</legend><div class="checks">'+activities.map(a=>check('activities',a,a)).join('')+'</div><div class="stack" id="controls"></div></fieldset><fieldset class="stack"><legend>Radio and crew</legend><div class="fields">'+input('radio','Radio name / call sign')+input('channel','Radio channel','number',true,'min="1" max="999"')+'</div>'+check('lone','yes','Lone worker')+'<div id="monitor" hidden><label>Monitoring contact, check-in and missed-contact response<textarea name="monitor" maxlength="1500"></textarea></label></div></fieldset><fieldset class="stack"><legend>Linked isolations</legend>'+(links||'<p class="muted">No isolation records available. Create any required boundaries in the isolation register before drafting this permit.</p>')+'</fieldset>'+submitButton('Save draft'),async d=>{
 const acts=d.getAll('activities');if(!acts.length)throw Error('Select at least one work activity.');
 const body=Object.fromEntries(d);Object.assign(body,{receiver:Number(body.receiver),channel:Number(body.channel),lone:d.has('lone'),expires:new Date(body.expires).toISOString(),activities:acts,controls:Object.fromEntries(acts.map(a=>[a,d.get('control-'+a)])),isoIds:d.getAll('isoIds')});
 const result=await api('permits',body);$('dialog').close();current=result.id;await refresh();toast('Draft saved.');});
 const f=$('modal-form');const warn=()=>{const c=f.elements.contractor.value.trim();$('rams-note').hidden=!c;$('rams-note').textContent='Missing RAMS for '+c+' · '+(f.elements.title.value.trim()||'new permit')+'. Save the draft, attach the job-specific PDF and record the review before issue.';};f.elements.contractor.oninput=warn;f.elements.title.oninput=warn;
 for(const a of activities){const wrapper=document.createElement('div');wrapper.innerHTML=areaInput('control-'+a,a+' · '+prompts[a],'maxlength="3000"');wrapper.hidden=true;wrapper.querySelector('textarea').disabled=true;$('controls').append(wrapper);const toggle=[...f.querySelectorAll('[name=activities]')].find(x=>x.value===a);toggle.onchange=()=>{wrapper.hidden=!toggle.checked;wrapper.querySelector('textarea').disabled=!toggle.checked;};}
 f.elements.lone.onchange=()=>{const on=f.elements.lone.checked;f.elements.channel.readOnly=on;if(on)f.elements.channel.value=4;$('monitor').hidden=!on;f.elements.monitor.required=on;};
}
function newIso(){
 modal('Record isolation','<div class="fields"><label>Discipline<select name="discipline">'+opts(['Mechanical','Electrical','Process'].map(v=>[v,v]))+'</select></label>'+input('asset','Asset / circuit')+input('point','Physical isolation point')+input('lock','Lock / tag identifier')+input('owner','Custodian')+input('review','Review due','date')+areaInput('proof','Verification method, evidence and responsible authority','maxlength="3000"')+'</div>'+check('retained','yes','Retain isolation independently of permit closure')+submitButton('Save isolation record'),async d=>{await api('isolations',{...Object.fromEntries(d),retained:d.has('retained')});$('dialog').close();await refresh();toast('Isolation recorded.');});
}
function kv(label,value){return '<div><dt>'+text(label)+'</dt><dd>'+text(value||'—')+'</dd></div>';}
function allowed(p,documents){
 const issuer=user.id===p.issuer,receiver=user.id===p.receiver,able=new Date(p.expires)>new Date();const result=[];
 if(issuer&&p.state==='Draft'){if(p.rams==='Awaiting review'){if(documents.find(d=>d.kind==='RAMS')?.screening==='Cleared')result.push('review');result.push('reject');}if(able&&(!p.contractor||p.rams==='Accepted'))result.push('issue');}
 if(receiver&&p.state==='Issued'&&able)result.push('accept');
 if((issuer||receiver)&&p.state==='Active')result.push('suspend');
 if(receiver&&['Active','Suspended','Issued'].includes(p.state))result.push('handback');
 if(issuer&&p.state==='Handback')result.push('close');return result;
}
async function detail(id){
 const seq=++requestSequence;const {permit:p,events,documents}=await api('permits/'+encodeURIComponent(id));if(seq!==requestSequence)return;current=id;
 const canUpload=p.state==='Draft'&&user.id===p.issuer;
 const els=allowed(p,documents), isos=board.isolations.filter(i=>p.isoIds.includes(i.id));
 $('main').innerHTML='<button class="textbutton back" id="back">Back to register</button><div class="top"><div><p class="mono">'+text(ref(p.id))+' · Revision '+text(p.version)+'</p><h1>'+text(p.title)+'</h1><p class="sub">'+text(p.area)+' / '+text(p.location)+'</p></div>'+tag(expired(p)?'Expired':p.state)+'</div>'+(p.contractor&&p.rams!=='Accepted'?'<p class="warning"><b>'+text(p.rams)+' RAMS</b> · '+text(p.contractor)+' · '+text(p.title)+'. Issue requires accepted coverage.</p>':'')+
 '<div class="split"><div><section class="panel inset"><h2>Permit details</h2><dl class="details">'+kv('Status',p.state)+kv('Valid until (UK)',date(p.expires))+kv('Issuer',person(p.issuer))+kv('Receiver / radio holder',person(p.receiver))+kv('Contractor',p.contractor||'Internal team')+kv('Asset tag',p.asset)+kv('Radio',p.radio+' · Channel '+p.channel)+kv('Working arrangement',p.lone?'Lone worker':'Work party')+(p.lone?kv('Monitoring arrangements',p.monitor):'')+'</dl></section><section class="panel inset"><h2>Activities and controls</h2>'+p.activities.map(a=>'<div class="control"><h3>'+text(a)+'</h3><p>'+text(p.controls[a])+'</p></div>').join('')+'</section><section class="panel inset"><h2>Linked isolations</h2>'+(isos.length?isos.map(i=>'<div class="control"><h3>'+text(i.discipline)+' · '+text(i.asset)+'</h3><p>'+text(i.point)+' · '+text(i.lock)+' · '+text(i.owner)+'</p><p>'+text(i.proof)+'</p><small>'+text(i.id)+(i.retained?' · Retained':'')+'</small></div>').join(''):'<p class="muted">No linked isolations.</p>')+'</section></div>'+
 '<div><section class="panel inset"><h2>Next action</h2><p>'+text(expired(p)?'Validity elapsed. '+next[p.state]:next[p.state])+'</p><div class="actions">'+els.map(a=>'<button class="'+(['suspend','reject'].includes(a)?'danger':'primary')+'" data-action="'+a+'">'+text(actions[a])+'</button>').join('')+'</div></section><section class="panel inset"><div class="row"><h2>Documents</h2>'+(canUpload?'<button class="secondary" id="attach">Attach PDF</button>':'')+'</div>'+(p.contractor?'<p>RAMS '+tag(p.rams)+'</p>':'')+(documents.length?documents.map(d=>'<div class="doc">'+(d.screening==='Cleared'?'<a href="/api/doc/'+encodeURIComponent(d.id)+'" download>'+text(d.name)+'</a>':'<b>'+text(d.name)+'</b> · Quarantined')+'<small>'+text(d.kind)+' · Permit revision '+text(d.revision)+'</small></div>').join(''):'<p class="muted">No PDFs attached.</p>')+'</section><section class="panel inset"><h2>Permit history</h2>'+events.map(e=>'<div class="event"><b>'+text(actions[e.action]||e.action)+'</b><small>'+text(e.actor)+' · '+text(date(e.at))+' UK · Rev '+text(e.version)+'</small>'+(e.note?'<p>'+text(e.note)+'</p>':'')+'</div>').join('')+'</section></div></div>';
 $('back').onclick=()=>{current=null;refresh().catch(e=>toast(e.message));};for(const b of $('main').querySelectorAll('[data-action]'))b.onclick=()=>sign(p,b.dataset.action);if($('attach'))$('attach').onclick=()=>attach(p);
 window.scrollTo(0,0);
}
function sign(p,action){
 const noteLabels={review:'Reviewed document revision, contractor scope and decision',reject:'Document revision and reason for rejection',handback:'Work party clearance, plant condition and outstanding defects',close:'Handback acceptance, restrictions and outstanding isolations',suspend:'Reason for suspension and site condition'};
 modal(actions[action],'<p class="note">'+text(user.name)+' · '+text(ref(p.id))+' · Revision '+text(p.version)+'<br>'+text(p.title)+'</p>'+(noteLabels[action]?areaInput('note',noteLabels[action],'maxlength="3000"'):'<label>Signing note (optional)<textarea name="note" maxlength="3000"></textarea></label>')+input('password','Confirm your password','password',true,'autocomplete="current-password"')+submitButton(actions[action]),async d=>{await api('permits/'+encodeURIComponent(p.id)+'/action',{...Object.fromEntries(d),version:p.version,action});$('dialog').close();await refresh();toast('Decision recorded.');});
}
function attach(p){
 modal('Attach PDF','<p class="note">The <a href="/sample-training-rams.pdf" download>sample training RAMS</a> is pre-cleared for the walkthrough. Other files require offline screening before download or acceptance.</p><label>Document type<select name="kind">'+opts([['RAMS','Contractor RAMS'],['Supporting PDF','Supporting PDF']])+'</select></label><label>PDF file (up to 512 KiB)<input type="file" required accept=".pdf,application/pdf" name="file"></label>'+submitButton('Attach document'),async d=>{if(d.get('file').size>524288)throw Error('Choose a PDF of 512 KiB or smaller.');d.set('version',String(p.version));await api('permits/'+encodeURIComponent(p.id)+'/doc',d);$('dialog').close();await refresh();toast('PDF attached.');});
}
init();
