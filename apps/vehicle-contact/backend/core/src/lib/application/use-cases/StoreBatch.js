// Store helpers shared by the legacy vehicle operations (VC-ADR-077: split out of VehicleOperations.js, unchanged).
// TUNEUP R1: ACTIVE vehicles with this business key — an equality query (index plate_normalized+province_code+status).
export const activeByPlate=(store,plate,province)=>store.list('vc_vehicles',{plate_normalized:String(plate),province_code:String(province),status:'ACTIVE'});
// W1 (VC-ADR-028): read independent rows in ONE parallel round and apply every business
// write in ONE commit. Firestore applies a commit all-or-nothing with per-write
// preconditions, so there is never a partial submit to compensate (no saga, no locks).
export function storeBatch(store){
 const readAll=reqs=>typeof store.readMany==='function'?store.readMany(reqs)
  :reqs.map(r=>r.kind==='one'?store.one(r.name,r.filter):r.kind==='versioned'?{row:store.one(r.name,r.filter),version:null}
   :r.kind==='newest'?store.listNewest(r.name,r.filter,r.limit||1):store.list(r.name,r.filter));
 const writeAll=ops=>{
  if(typeof store.writeMany==='function')return store.writeMany(ops);
  for(const o of ops){if(o.op==='insert')store.insert(o.table,o.data);else if(o.op==='update')store.update(o.table,o.key,o.fields);else store.remove(o.table,o.key);}
  return true;
 };
 return {readAll,writeAll};
}
