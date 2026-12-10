// Both assistant panels share a provider choice within the studio.
export const PROVIDERS={
 codex:'Codex · подписка ChatGPT',
 bridge:'Codex · локальный мост',
 claude:'Claude · API-ключ',
 manual:'Вручную · через буфер'
};
const PROVIDER_KEY='pose-lab-llm-provider';
let provider='codex';
try{const saved=localStorage.getItem(PROVIDER_KEY);if(Object.hasOwn(PROVIDERS,saved))provider=saved;}catch{}
export const getProvider=()=>provider;
export function setProvider(id){
 if(!Object.hasOwn(PROVIDERS,id)||id===provider)return;
 provider=id;
 try{localStorage.setItem(PROVIDER_KEY,id);}catch{}
 window.dispatchEvent(new Event('pose-assistant-provider'));
}
export const isManual=()=>provider==='manual';

export async function assistantConnection(id,signal){
 if(id==='manual')return {ready:true,message:'Вручную · запрос копируется в буфер'};
 const deadline=AbortSignal.timeout(12000);
 const response=await fetch('/api/assistant/status?provider='+encodeURIComponent(id),{signal:signal?AbortSignal.any([signal,deadline]):deadline});
 if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))
  throw new Error('Сервер помощника недоступен. Перезапусти POSE LAB и проверь подключение.');
 return response.json();
}
