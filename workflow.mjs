import {randomUUID,createHash} from 'node:crypto';
import {ProviderError,sleep} from './provider.mjs';
export class InputError extends Error{constructor(message){super(message);this.status=400;}}
export function image(input){
 if(!input||!['image/jpeg','image/png'].includes(input.mime)||typeof input.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64))throw new InputError('Use a JPEG or PNG file.');
 const bytes=Buffer.from(input.base64,'base64');if(bytes.length<8||bytes.length>4*1024*1024)throw new InputError('Each image must be at most 4 MB and contain image data.');
 const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));const jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if((input.mime==='image/png'&&!png)||(input.mime==='image/jpeg'&&!jpg))throw new InputError('Image type does not match file bytes.');
 return {bytes,mime:input.mime};
}
export function validate(input){
 if(input?.adultConsent!==true||input?.imageRights!==true)throw new InputError('Confirm adult photo consent and rights to every image.');
 const person=image(input.person);if(!Array.isArray(input.garments)||input.garments.length<1||input.garments.length>3)throw new InputError('Choose one to three garments.');
 const garments=input.garments.map(g=>{if(typeof g.title!=='string'||g.title.trim().length<1||g.title.length>120)throw new InputError('Give each garment a title of 1–120 characters.');return {...image(g),title:g.title.trim()};});
 return {person,garments};
}
export const fingerprint=input=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
const safeCode=e=>e instanceof ProviderError?e.code:'WORKFLOW_ERROR';
export function view(board){return {id:board.id,status:board.status,createdAt:board.createdAt,expiresAt:board.expiresAt,items:board.items.map(({title,status,resultUrl,errorCode})=>({title,status,resultUrl,errorCode})),notice:'Try-on images are AI-generated visualizations, not a size or fit guarantee. Provider result links expire after about 24 hours.'};}
export function makeBoard(owner,requestKey,input){const validated=validate(input);return {id:randomUUID(),owner,requestKey,fingerprint:fingerprint(input),createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60*60*1000).toISOString(),status:'queued',input:validated,items:validated.garments.map(g=>({title:g.title,status:'queued',resultUrl:null,errorCode:null,providerId:null,idempotencyKey:randomUUID()}))};}
export async function execute(board,client,{wait=sleep,now=Date.now,pollInterval=2500,pollDeadline=180000}={}){
 board.status='running';let personId;
 try{personId=await client.upload(board.input.person.bytes,board.input.person.mime);}catch(e){for(const item of board.items){item.status='failed';item.errorCode=safeCode(e);}board.status='failed';delete board.input;return;}
 // Serial starts bound credit use and provider account rate. Each garment owns
 // one stable idempotency key, including all transport retries.
 for(let i=0;i<board.items.length;i++){
  const item=board.items[i],garment=board.input.garments[i];item.status='uploading';
  try{
   const garmentId=await client.upload(garment.bytes,garment.mime);
   const start=await client.create({personImageId:personId,garmentImageId:garmentId,title:item.title},item.idempotencyKey);item.providerId=start.id;item.status='pending';
   const end=now()+pollDeadline;
   while(now()<end){await wait(pollInterval);const r=await client.get(item.providerId);if(r.status==='success'){item.status='success';item.resultUrl=r.resultUrl;break;}if(r.status==='failed'){item.status='failed';item.errorCode='TRYON_FAILED';break;}}
   if(item.status==='pending'){item.status='timed_out';item.errorCode='POLL_DEADLINE';}
  }catch(e){if(e?.crash)throw e;item.status='failed';item.errorCode=safeCode(e);}
 }
 board.status=board.items.every(i=>i.status==='success')?'success':board.items.some(i=>i.status==='success')?'partial':'failed';delete board.input;
}
