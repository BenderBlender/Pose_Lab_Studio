export const ACTOR_COLOR_STYLE='actor-color';
const PALETTE=['#7fb9e9','#eea874','#a5c879','#cb94db','#e98fa2','#74c9bd','#dec16b','#9e9eea'];
export const actorColor=(id,color)=>color??PALETTE[(Number(id.split('-').at(-1))-1)%PALETTE.length]??PALETTE[0];
export const validActorColor=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);

