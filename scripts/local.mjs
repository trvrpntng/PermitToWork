import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname} from 'node:path';
import {accounts,show} from './accounts.mjs';
import {open} from './sqlite.mjs';
import worker from '../src/worker.js';
const portFlag=process.argv.indexOf('--port');
const root=resolve('public'),port=Number(portFlag>=0?process.argv[portFlag+1]:process.env.PORT||8787);
await mkdir('.local',{recursive:true,mode:0o700});
const DB=open('.local/training.sqlite');
if(!DB.prepare('SELECT id FROM users LIMIT 1').first()){
  const rows=await accounts();
  DB.batch(rows.map(r=>DB.prepare('INSERT INTO users(username,name,role,salt,hash) VALUES(?,?,?,?,?)').bind(r.username,r.name,r.role,r.salt,r.hash)));
  show(rows);
}
const ASSETS={async fetch(req){
  const path=new URL(req.url).pathname;
  const target=join(root,path==='/'?'index.html':path);
  if(!target.startsWith(root+'/'))return new Response(null,{status:404});
  try{return new Response(await readFile(target),{headers:{'Content-Type':({'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.pdf':'application/pdf'})[extname(target)]||'application/octet-stream'}})}catch{return new Response(null,{status:404})}
}};
createServer(async(incoming,out)=>{
  try{
    const chunks=[];let length=0;
    for await(const chunk of incoming){length+=chunk.length;if(length>600000){out.writeHead(413);return out.end()}chunks.push(chunk)}
    const request=new Request('http://'+incoming.headers.host+incoming.url,{method:incoming.method,headers:incoming.headers,body:chunks.length?Buffer.concat(chunks):undefined});
    const result=await worker.fetch(request,{ASSETS,DB});
    out.writeHead(result.status,Object.fromEntries(result.headers));out.end(Buffer.from(await result.arrayBuffer()));
  }catch{out.writeHead(500);out.end()}
}).listen(port,'127.0.0.1',()=>console.log('Open http://127.0.0.1:'+port+'   |   Training database: .local/training.sqlite'));
