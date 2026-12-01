import {passwordHash,random} from '../src/security.js';
import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
export async function accounts(){
  const rows=[];
  for(const [username,name] of [['issuer','Alex Morgan'],['receiver','Sam Reed'],['supervisor','Jo Ellis']]){
    const password=random().slice(0,24),salt=random();
    rows.push({username,name,role:username,password,salt,hash:await passwordHash(password,salt)});
  }
  return rows;
}
export function show(rows){
  console.log('Training accounts. Store these passwords privately.\n');
  for(const r of rows)console.log(r.username+'  '+r.name+'  '+r.password);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const rows=await accounts(),path=process.argv[2];
  if(!path)throw Error('Supply a new path outside the public directory for the bootstrap SQL.');
  const quote=v=>"'"+v.replaceAll("'","''")+"'";
  const sql=rows.map(r=>'INSERT INTO users(username,name,role,salt,hash) VALUES('+[r.username,r.name,r.role,r.salt,r.hash].map(quote).join(',')+');').join('\n');
  await writeFile(path,sql,{flag:'wx',mode:0o600});show(rows);
}
