
const iso=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const key=value=>typeof value==='string'&&value.trim().length>0&&value.length<=250;
export function normalizeExternalOccupancy(input){
 const {provider,account,listing,uid,start,end,status}=input??{};
 if(![provider,account,listing,uid].every(key)||!iso(start)||!iso(end)||end<=start||!['occupied','cancelled'].includes(status))throw new TypeError('Invalid external occupancy');
 return {provider,account,listing,uid,start,end,status,identity:JSON.stringify([provider,account,listing,uid])};
}
export function compareSnapshots(previous,current,{complete=false}={}){
 const before=new Map(previous.map(raw=>{const x=normalizeExternalOccupancy(raw);return [x.identity,x]}));
 const after=new Map();
 for(const raw of current){const x=normalizeExternalOccupancy(raw);if(after.has(x.identity))throw new TypeError('Duplicate UID in snapshot');after.set(x.identity,x);}
 return {upserts:[...after.values()],missing:complete?[...before.values()].filter(x=>!after.has(x.identity)):[],releaseAutomatically:false};
}
