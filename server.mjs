import {Journal,executeDurable,reconcile} from './durable.mjs';
import http from 'node:http';import {readFile} from 'node:fs/promises';import {fileURLToPath} from 'node:url';import {randomBytes} from 'node:crypto';
import {ClothsyClient} from './provider.mjs';import {InputError,makeBoard,fingerprint,execute,view} from './workflow.mjs';
const publicRoot=fileURLToPath(new URL('./public/',import.meta.url));
export function createApp({key=process.env.CLOTHSY_API_KEY,client=new ClothsyClient({key}),stateDirectory}={}){
 const sessions=new Map(),boards=new Map();let active=0;const journal=stateDirectory?new Journal(stateDirectory):null;
 if(journal)for(const b of journal.load()){if(Date.parse(b.expiresAt)>Date.now()){boards.set(b.id,b);sessions.set(b.owner,Date.parse(b.expiresAt));}}
 let recovering=!!journal&&!!key;
 if(recovering)queueMicrotask(async()=>{try{for(const b of boards.values()){if(!['success','partial'].includes(b.status)){active++;try{await reconcile(b,client,journal);}catch{b.status='attention';journal.save(b);}finally{active--;}}}}finally{recovering=false;}});
 const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 return http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data: https:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try{
   const host=req.headers.host||'localhost';const expected='http://'+host;const path=new URL(req.url,expected).pathname;
   // Loopback-only by design. Public deployment needs authentication and a
   // persistent private store, not an exposed credit-consuming proxy.
   if(!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)){send(res,403,{error:'Loopback deployment only.'});return;}
   if(req.method==='POST'&&req.headers.origin!==expected){send(res,403,{error:'Open this page locally before sending a request.'});return;}
   for(const [sid,expires] of sessions)if(expires<Date.now())sessions.delete(sid);
   for(const [id,b] of boards)if(Date.parse(b.expiresAt)<Date.now()&&!['running','queued'].includes(b.status))boards.delete(id);
   let sid=req.headers.cookie?.match(/(?:^|; )wardrobe_session=([a-f0-9]{48})(?:;|$)/)?.[1];
   if(!sid||!sessions.has(sid)){if(sessions.size>=128){send(res,503,{error:'Session capacity reached. Try later.'});return;}sid=randomBytes(24).toString('hex');sessions.set(sid,Date.now()+60*60*1000);res.setHeader('Set-Cookie',`wardrobe_session=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600`);}
   if(req.method==='GET'&&path==='/api/config'){send(res,200,{configured:!!key,mode:key?'live-provider':'unconfigured',maxGarments:3});return;}
   if(req.method==='GET'&&path.startsWith('/api/boards/')){const b=boards.get(path.split('/').pop());if(!b||b.owner!==sid){send(res,404,{error:'Board not found.'});return;}send(res,200,view(b));return;}
   if(req.method==='POST'&&path==='/api/boards'){
    if(!key){send(res,503,{code:'PROVIDER_NOT_CONFIGURED',error:'A server-side Clothsy API key is required. No image has been uploaded.'});return;}
    if(!String(req.headers['content-type']||'').startsWith('application/json')){send(res,415,{error:'Use JSON.'});return;}
    let body='',size=0;for await(const chunk of req){size+=chunk.length;if(size>23*1024*1024)throw new InputError('Images exceed upload limit.');body+=chunk;}
    let input;try{input=JSON.parse(body);}catch{throw new InputError('Invalid JSON.');}
    const requestKey=req.headers['idempotency-key'];if(typeof requestKey!=='string'||!/^[a-zA-Z0-9_-]{8,128}$/.test(requestKey))throw new InputError('A valid request key is required.');
    const existing=[...boards.values()].find(b=>b.owner===sid&&b.requestKey===requestKey);
    if(existing){if(existing.fingerprint!==fingerprint(input)){send(res,409,{error:'Request key already belongs to different images.'});return;}send(res,200,view(existing));return;}
    if(recovering||active>=2||[...boards.values()].filter(b=>b.owner===sid).length>=5){send(res,429,{error:'Board limit reached. Wait for existing work to finish.'});return;}
    const b=makeBoard(sid,requestKey,input);boards.set(b.id,b);active++;(journal?executeDurable(b,client,journal):execute(b,client)).catch(()=>{b.status='attention';}).finally(()=>active--);send(res,202,view(b));return;
   }
   const assets={'/':['index.html','text/html'],'/app.mjs':['app.mjs','text/javascript'],'/resume.mjs':['resume.mjs','text/javascript'],'/style.css':['style.css','text/css']};
   if(req.method==='GET'&&assets[path]){const [f,type]=assets[path];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(await readFile(publicRoot+f));return;}
   send(res,404,{error:'Not found.'});
  }catch(e){send(res,e instanceof InputError?400:500,{error:e instanceof InputError?e.message:'Request could not be completed.'});}
 });
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const port=Number(process.env.PORT||8786);createApp({stateDirectory:process.env.WARDROBE_STATE_DIR||'.wardroberelay-state'}).listen(port,'127.0.0.1',()=>console.log(`WardrobeRelay local app: http://127.0.0.1:${port} (${process.env.CLOTHSY_API_KEY?'provider configured':'provider NOT configured'})`));}
