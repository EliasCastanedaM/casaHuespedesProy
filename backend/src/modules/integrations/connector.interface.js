
export const CAPABILITIES=Object.freeze(['importOccupancy','importReservations','exportAvailability','receiveEvents']);
export function defineConnector({id,capabilities=[],...methods}){
 if(typeof id!=='string'||!id.trim()||!Array.isArray(capabilities)||capabilities.some(c=>!CAPABILITIES.includes(c)||typeof methods[c]!=='function'))throw new TypeError('Invalid connector contract');
 return Object.freeze({id,capabilities:Object.freeze([...new Set(capabilities)]),...methods});
}
export async function pullOccupancy(connector,mapping){
 if(!connector.capabilities.includes('importOccupancy'))return {supported:false,events:[]};
 const events=await connector.importOccupancy(mapping);
 if(!Array.isArray(events))throw new TypeError('Incomplete snapshot; preserve existing occupancy');
 return {supported:true,events};
}
export function mockConnector(events=[]){return defineConnector({id:'mock',capabilities:['importOccupancy'],importOccupancy:async()=>structuredClone(events)});}
