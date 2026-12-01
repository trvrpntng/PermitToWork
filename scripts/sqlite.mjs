import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
export function open(path=':memory:'){
  const raw=new DatabaseSync(path);
  raw.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
  if(!raw.prepare("SELECT name FROM sqlite_master WHERE name='users'").get())raw.exec(readFileSync(new URL('../migrations/0001_initial.sql',import.meta.url),'utf8'));
  function prepare(sql,args=[]){
    const stmt=raw.prepare(sql),values=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);
    return {bind:(...params)=>prepare(sql,params),first:()=>stmt.get(...values)??null,all:()=>({results:stmt.all(...values)}),run:()=>({meta:{changes:stmt.run(...values).changes}})};
  }
  function batch(statements){
    raw.exec('BEGIN IMMEDIATE');
    try{const result=statements.map(s=>s.run());raw.exec('COMMIT');return result}catch(e){raw.exec('ROLLBACK');throw e}
  }
  return {raw,prepare,batch};
}
