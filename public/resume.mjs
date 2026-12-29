export const resumeKey='wardroberelay-board-v1';
const valid=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(id);
export function rememberBoard(storage,id){if(!valid(id))throw Error('Invalid board reference.');storage.setItem(resumeKey,id);}
export async function restoreBoard(storage,load){
 const id=storage.getItem(resumeKey);if(!id)return {state:'none'};
 if(!valid(id)){storage.removeItem(resumeKey);return {state:'missing'};}
 try{const board=await load(id);if(board.id!==id||!Array.isArray(board.items))throw Error('Invalid saved-board response.');return {state:'restored',board};}
 catch(e){if([404,410].includes(e.status)){storage.removeItem(resumeKey);return {state:'missing'};}throw e;}
}
export async function pollBoard(initial,load,{wait=ms=>new Promise(r=>setTimeout(r,ms)),onUpdate=()=>{},limit=240}={}){
 let current=initial;
 for(let n=0;n<limit&&['running','queued'].includes(current.status);n++){await wait(2500);current=await load(current.id);onUpdate(current);}
 return current;
}
