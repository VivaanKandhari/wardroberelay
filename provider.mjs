const BASE='https://api.clothsyai.fabricvton.com/api/v1';
const transient=new Set([429,500,502,503]);
export class ProviderError extends Error{constructor(code,status=502,retryAfter=0){super(code);this.name='ProviderError';this.code=code;this.status=status;this.retryAfter=retryAfter;}}
export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export class ClothsyClient{
 constructor({key,transport=fetch,wait=sleep,timeout=20000,maxAttempts=3}={}){this.key=key;this.transport=transport;this.wait=wait;this.timeout=timeout;this.maxAttempts=maxAttempts;}
 async request(path,{method='GET',body,headers={}}={}){
  if(!this.key)throw new ProviderError('PROVIDER_NOT_CONFIGURED',503);
  for(let attempt=0;attempt<this.maxAttempts;attempt++){
   let response;
   try{response=await this.transport(BASE+path,{method,body,headers:{Authorization:`Bearer ${this.key}`,...headers},signal:AbortSignal.timeout(this.timeout),redirect:'error'});}catch{
    if(attempt===this.maxAttempts-1)throw new ProviderError('PROVIDER_NETWORK_TIMEOUT',504);
    await this.wait(1000*2**attempt);continue;
   }
   let data;try{data=await response.json();}catch{throw new ProviderError('INVALID_PROVIDER_RESPONSE',502);}
   if(response.ok)return data;
   const code=/^[A-Z_]{1,80}$/.test(data?.code||'')?data.code:'PROVIDER_ERROR';
   const retrySeconds=Math.max(0,Number(response.headers.get('Retry-After'))||0);
   if(transient.has(response.status)&&attempt<this.maxAttempts-1){
    // Stop instead of retrying early if an unusually long wait is requested.
    if(retrySeconds>30)throw new ProviderError(code,response.status,retrySeconds);
    await this.wait(Math.max(retrySeconds*1000,1000*2**attempt));continue;
   }
   throw new ProviderError(code,response.status,retrySeconds);
  }
 }
 async upload(bytes,mime){const form=new FormData();form.set('file',new Blob([bytes],{type:mime}),mime==='image/png'?'image.png':'image.jpg');const r=await this.request('/images',{method:'POST',body:form});if(typeof r.id!=='string'||!r.id.startsWith('img_'))throw new ProviderError('INVALID_PROVIDER_RESPONSE');return r.id;}
 async create({personImageId,garmentImageId,title},idempotencyKey){const r=await this.request('/tryons',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':idempotencyKey},body:JSON.stringify({personImageId,garmentImageId,title,consent:true})});if(typeof r.id!=='string'||!['pending','success'].includes(r.status))throw new ProviderError('INVALID_PROVIDER_RESPONSE');return r;}
 async get(id){if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw new ProviderError('INVALID_PROVIDER_JOB_ID');const r=await this.request('/tryons/'+encodeURIComponent(id));if(!['pending','success','failed'].includes(r.status))throw new ProviderError('INVALID_PROVIDER_RESPONSE');if(r.status==='success'){let u;try{u=new URL(r.resultUrl);}catch{throw new ProviderError('INVALID_RESULT_URL');}if(u.protocol!=='https:'||u.username||u.password)throw new ProviderError('INVALID_RESULT_URL');}return r;}
}
