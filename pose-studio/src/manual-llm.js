// «Вручную»: any chat (Claude Desktop, claude.ai, ChatGPT…) becomes the model.
// The studio copies the full request to the clipboard; the user pastes the
// JSON answer back, and it goes through the same validation as a live reply.
export async function requestText(kind){
 const response=await fetch('/api/assistant/prompt?kind='+kind);if(!response.ok)throw new Error('Сервер студии не отдал текст запроса');
 return response.json();
}
export function composeRequest({instruction,schema},payload){
 return `${instruction}\n\nReturn ONLY one JSON object (no prose, no code fences) that matches this JSON Schema:\n${JSON.stringify(schema)}\n\nSCENE AND DIALOGUE DATA:\n${JSON.stringify(payload)}`;
}
export async function copyText(text){
 try{await navigator.clipboard.writeText(text);return true;}catch{return false;}
}
// Accepts a bare object, a fenced ```json block or an answer with text around it.
export function parseReply(text){
 const raw=String(text??'').trim();if(!raw)throw new Error('Вставь ответ модели');
 const fenced=raw.match(/```(?:json)?\s*([\s\S]*?)```/i);const candidates=[fenced?.[1],raw,raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1)].filter(Boolean);
 for(const c of candidates){try{const value=JSON.parse(c);if(value&&typeof value==='object'&&!Array.isArray(value))return value;}catch{}}
 throw new Error('В ответе нет JSON-объекта. Скопируй ответ модели целиком.');
}
// Small paste box shown under a request: textarea + «Применить ответ».
export function pasteBox(host,{onApply,hint}){
 const box=document.createElement('div');box.className='manual-llm';
 box.innerHTML=`<p class="note">${hint}</p><textarea rows="4" placeholder="Сюда — ответ модели (JSON)"></textarea><div class="staging-actions"><button type="button" data-manual="copy">Скопировать запрос ещё раз</button><button type="button" class="accent" data-manual="apply">Применить ответ</button></div><p class="note manual-status" role="status"></p>`;
 const textarea=box.querySelector('textarea'),status=box.querySelector('.manual-status');
 box.querySelector('[data-manual=apply]').onclick=async()=>{try{status.textContent='';const message=await onApply(parseReply(textarea.value));status.textContent=message??'Применено.';}catch(error){status.textContent=error.message;}};
 host.append(box);return {box,textarea,status,copyButton:box.querySelector('[data-manual=copy]')};
}
