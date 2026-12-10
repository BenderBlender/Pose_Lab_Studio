export const MAX_ASSISTANT_REFERENCES=8;
export const MAX_ASSISTANT_IMAGE_LENGTH=896*1024;
const supportedTypes=new Set(['image/png','image/jpeg','image/webp']);

export function isSceneLayoutRequest(message){
 return /^(?:пожалуйста[,\s]+)?(?:добавь|создай|собери|построй|сделай|расставь|размести|обставь)\s+(?:(?:блочн\S*|детск\S*|замков\S*|уютн\S*|всю|весь)\s+){0,3}(?:интерьер|комнату|гостиную|спальню|кухню|мебель|обстановку|декорации|предметы|ассеты|сцену)(?=$|[\s,.!?:])/iu.test(message.trim());
}

export function wantsReferenceImage(message){
 const command=/(?:сгенерир(?:уй(?:те)?|овать)|нарису(?:й(?:те)?|вать)|создай(?:те)?|создать)\s+(?:(?:мне|сначала|отдельн\S*|нов\S*|одн\S*|референсн\S*|дополнительн\S*)\s+){0,3}(?:изображен\S*|картинк\S*|иллюстраци\S*|референс\S*|концепт-арт\S*)/i;
 return message.split(/[.!?\n]/).some(line=>{
  if(/(?:не\s+(?:надо\s+|нужно\s+)?|без\s+)(?:генерир|сгенерир|созда|рисова|нарису|генераци)/i.test(line)||
   /(?:do not|don't|without)\s+(?:generat|creat|draw)/i.test(line))return false;
  return command.test(line)||/\b(?:generate|create|draw)\s+(?:(?:a|an|the|new|reference)\s+){0,3}(?:image|illustration|concept art)\b/i.test(line);
 });
}

export async function imageForAssistant(file,{maxSide=1024,type='image/png',maxBytes=15*1024*1024,maxLength=Infinity}={}){
 if(!supportedTypes.has(file.type))throw new Error('Выбери изображение PNG, JPEG или WebP.');
 if(file.size>maxBytes)throw new Error(`Картинка больше ${maxBytes/(1024*1024)} МБ.`);
 const bitmap=await createImageBitmap(file).catch(()=>{throw new Error('Не удалось открыть изображение.');});
 try{
  const initialScale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d');
  for(let scale=initialScale; ;scale*=.8){
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));
   canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   if(type==='image/jpeg'){context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);}
   context.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const image=canvas.toDataURL(type,scale===initialScale?.9:.84);
   if(image.length<=maxLength)return image;
   if(canvas.width===1&&canvas.height===1)throw Error('Не удалось уменьшить изображение до допустимого размера.');
  }
 }finally{bitmap.close();}
}
