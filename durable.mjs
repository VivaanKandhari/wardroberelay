import {mkdirSync,readFileSync,readdirSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {execute} from './workflow.mjs';import {sleep} from './provider.mjs';
// Metadata only: never serialize raw photo buffers or the provider secret.
export function snapshot(board){const {input,...record}=board;return structuredClone(record);}
export class Journal{
 constructor(directory){this.directory=directory;mkdirSync(directory,{recursive:true,mode:0o700});}
 save(board){if(!/^[a-f0-9-]{36}$/.test(board.id))throw Error('Invalid journal ID');const target=join(this.directory,board.id+'.json'),temp=target+'.tmp';const fd=openSync(temp,'w',0o600);try{writeFileSync(fd,JSON.stringify(snapshot(board)));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,target);}
 load(){return readdirSync(this.directory).filter(f=>/^[a-f0-9-]{36}\.json$/.test(f)).map(f=>{const r=JSON.parse(readFileSync(join(this.directory,f),'utf8'));if(r.id+'.json'!==f||!Array.isArray(r.items)||typeof r.owner!=='string')throw Error('Invalid checkpoint; manual inspection required');return r;});}
}
function overall(b){b.status=b.items.every(i=>i.status==='success')?'success':b.items.some(i=>['ambiguous','needs_input'].includes(i.status))?'attention':b.items.some(i=>i.status==='success')?'partial':'failed';}
export async function executeDurable(board,client,journal,{hook=async()=>{},...options}={}){
 journal.save(board);
 const wrapped={
  upload:client.upload.bind(client),
  create:async(payload,key)=>{const item=board.items.find(i=>i.idempotencyKey===key);item.createIntent={payload,key,at:Date.now()};journal.save(board);await hook('before_create',board);let r;try{r=await client.create(payload,key);}catch(e){if([400,401,402,403,413,422].includes(e.status)){item.createRejected=true;journal.save(board);}throw e;}await hook('after_provider_accept',board);item.providerId=r.id;journal.save(board);return r;},
  get:client.get.bind(client)
 };
 try{await execute(board,wrapped,{...options,wait:async ms=>{journal.save(board);await (options.wait||sleep)(ms);}});for(const item of board.items)if(item.createIntent&&!item.providerId&&!item.createRejected){item.status='ambiguous';item.errorCode='CREATE_OUTCOME_UNKNOWN';}overall(board);journal.save(board);}catch(e){
  // A simulated process crash must leave the last durable checkpoint untouched.
  if(e?.crash)throw e;
  board.status='attention';for(const item of board.items)if(item.createIntent&&!item.providerId){item.status='ambiguous';item.errorCode='CREATE_OUTCOME_UNKNOWN';}journal.save(board);throw e;
 }
}
export async function reconcile(board,client,journal,{now=Date.now,wait=sleep,pollInterval=2500,pollDeadline=180000,hook=async()=>{}}={}){
 for(const item of board.items){
  if(['success','failed'].includes(item.status)&&(!item.createIntent||item.providerId||item.createRejected))continue;
  if(!item.providerId){
   if(!item.createIntent){item.status='needs_input';item.errorCode='INTERRUPTED_BEFORE_CREATE';journal.save(board);continue;}
   // Uploaded image IDs expire at24h. Stop conservatively at23h; never mint a
   // replacement key or re-upload/re-create a possibly charged operation.
   if(now()-item.createIntent.at>=23*60*60*1000){item.status='ambiguous';item.errorCode='RECONCILIATION_WINDOW_EXPIRED';journal.save(board);continue;}
   try{const r=await client.create(item.createIntent.payload,item.createIntent.key);await hook('after_reconcile_accept',board);item.providerId=r.id;item.status='pending';journal.save(board);}catch(e){if(e?.crash)throw e;item.status='ambiguous';item.errorCode='CREATE_OUTCOME_UNKNOWN';journal.save(board);continue;}
  }
  const end=now()+pollDeadline;item.status='pending';
  try{while(now()<end){const r=await client.get(item.providerId);if(r.status==='success'){item.status='success';item.resultUrl=r.resultUrl;item.errorCode=null;break;}if(r.status==='failed'){item.status='failed';item.errorCode='TRYON_FAILED';break;}await wait(pollInterval);}if(item.status==='pending'){item.status='ambiguous';item.errorCode='POLL_OUTCOME_UNKNOWN';}}catch{item.status='ambiguous';item.errorCode='POLL_OUTCOME_UNKNOWN';}
  journal.save(board);
 }
 overall(board);journal.save(board);return board;
}
