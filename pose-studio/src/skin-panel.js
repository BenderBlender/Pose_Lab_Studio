import {SKIN_DEFAULTS,SKIN_RANGES} from './ragdoll-skin.js';

// Sliders for the generated skin, shared by the inspector and the constructor.
const LABELS={round:['Скругление','острые грани → мягкие формы'],blend:['Слияние','раздельные звенья → единое тело'],inflate:['Толщина','тоньше → толще, м'],resolution:['Детализация','грубая сетка → мелкая'],smooth:['Сглаживание','ступеньки → гладко']};
const STEPS={round:.05,blend:.05,inflate:.005,resolution:8,smooth:1};
export function skinControls(host,{get,set,live=null}){
 host.classList.add('skin-controls');host.replaceChildren();const inputs={};
 for(const key of Object.keys(SKIN_DEFAULTS)){
  const [min,max]=SKIN_RANGES[key],label=document.createElement('label'),out=document.createElement('output'),input=document.createElement('input'),hint=document.createElement('small');
  label.className='range-label skin-row';label.textContent=LABELS[key][0];hint.textContent=LABELS[key][1];input.type='range';input.min=min;input.max=max;input.step=STEPS[key];
  const fmt=v=>key==='inflate'?(v>=0?'+':'')+Math.round(v*1000)+' мм':key==='resolution'||key==='smooth'?String(Math.round(v)):Math.round(v*100)+'%';
  input.oninput=()=>{out.textContent=fmt(Number(input.value));live?.(read());};
  input.onchange=()=>set(read());
  label.append(out);host.append(label,input,hint);inputs[key]={input,out,fmt};
 }
 const actions=document.createElement('div');actions.className='staging-actions';const reset=document.createElement('button');reset.textContent='Скин по умолчанию';reset.onclick=()=>set(undefined);actions.append(reset);host.append(actions);
 function read(){const out={};for(const [key,{input}]of Object.entries(inputs)){const v=Number(input.value);if(Math.abs(v-SKIN_DEFAULTS[key])>1e-9)out[key]=v;}return Object.keys(out).length?out:undefined;}
 function refresh(){const s={...SKIN_DEFAULTS,...(get()??{})};for(const [key,{input,out,fmt}]of Object.entries(inputs)){input.value=s[key];out.textContent=fmt(s[key]);}}
 refresh();return {refresh,read};
}
