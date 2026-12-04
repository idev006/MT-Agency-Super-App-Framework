import {assertVehicleTransition,stickerCategory,vehicleBusinessKey} from '../../domain/policies/VehicleLifecycle.js';
import {activeByPlate,storeBatch} from './StoreBatch.js';
import {createRegistrationReview} from './RegistrationReviewOperation.js';
import {qrReason,QR_SYSTEM_REASONS} from '../../domain/policies/QrReasonPolicy.js';
import {paginate} from '../pagination/Pagination.js';
import {createChangeReview} from './ChangeReviewOperation.js';
import {createQrHistory} from './QrHistoryOperation.js';
import {createQrExport} from './QrExportOperation.js';
import {runFlowSync} from '../flows/FlowRunner.js';
import {vehicleHistoryFlow,vehicleLookupFlow,vehicleDetailFlow,contactReadFlow,qrResolveFlow} from '../flows/VehicleReadFlows.js';
import {registrationSubmitFlow} from '../flows/RegistrationSubmitFlow.js';
import {LEGACY_ENGINE} from '../../domain/policies/PublicRegistrationPolicy.js';
import {photoLinks} from '../../domain/policies/PhotoLayout.js';
import {PHOTO_POLICY_KEY,readPhotoPolicy} from '../../domain/policies/PhotoPolicy.js';
import {needThaiPhone, phoneE164} from '../../domain/policies/PhonePolicy.js';
export function createVehicleOperations({store,security,campaigns,references,drivePhotos=null}) {
 const need=(v,name,max=200)=>{if(typeof v!=='string'||!v.trim()||v.length>max||/^[=+@]/.test(v.trim()))throw new Error('INVALID_'+name);return v.trim();};
 const now=()=>security.now(),id=()=>security.secretToken();
 const deps={now,id,sha256:x=>security.sha256(x)}; // what the shared flows need
 const phone = v => phoneE164(needThaiPhone(v)); // any Thai form (PhonePolicy) → the stored E.164; the store rule adds phone
 const audit=(actor,kind,entity,action,identity={})=>store.insert('vc_change_audit',{
  audit_id:identity.auditId||id(),actor_id:actor&&actor.userId||'PUBLIC_CAMPAIGN',entity_type:kind,entity_id:entity,
  action,redacted_summary:action,correlation_id:identity.correlationId||id().slice(0,16),created_at:now()
 });
 function activeVehicle(vehicleId){
  const row=store.one('vc_vehicles',{vehicle_id:need(vehicleId,'VEHICLE_ID')});
  if(!row||row.status!=='ACTIVE')throw new Error('VEHICLE_NOT_ACTIVE');
  return row;
 }
 const {readAll,writeAll}=storeBatch(store);
 const changeReview=createChangeReview({store,need,now,id,readAll,writeAll});
 // registrations.submit = the shared flow (application/flows/RegistrationSubmitFlow.js, phase 3 wave 2b); the reference rows
 // come from the same process memo as references.registration
 const registrationSubmit=p=>runFlowSync(registrationSubmitFlow(p,LEGACY_ENGINE,deps),{store,memo:references&&references.memo||null});
 function registrationPending(p){
  const items=store.list('vc_registration_requests',{status:'PENDING_APPROVAL'})
   .map(r=>({requestId:r.request_id,vehicleId:r.vehicle_id,submittedAt:r.submitted_at,status:r.status}));
  return paginate(items,p,{defaultLimit:50,maxLegacyLimit:100});
 }
 function registrationDetail(p){
  const r=store.one('vc_registration_requests',{request_id:need(p.requestId,'REQUEST_ID')});
  if(!r)throw new Error('NOT_FOUND');
  const application=JSON.parse(r.application_json),policy=readPhotoPolicy(store.one('vc_settings',{key:PHOTO_POLICY_KEY}));
  // VC-ADR-050 PR B: each evidence photo carries its Drive links (the reviewer's browser loads it directly)
  if(Array.isArray(application.photos))application.photos=application.photos.map(f=>({...f,...photoLinks(f.storageRef,policy)}));
  return {requestId:r.request_id,status:r.status,application,submittedAt:r.submitted_at};
 }
 const registrationReview=createRegistrationReview({store,security,need,now,id,readAll,writeAll,audit,drivePhotos});
 // officer-path reads: the shared flows (VC-ADR-046 phase 2b) — the Node core runs the same ones
 function vehicleLookup(p,a){return runFlowSync(vehicleLookupFlow(p,a,deps),{store});}
 // detail = view + Vehicle 360 + sticker (VC-ADR-036 S2, VC-ADR-038)
 function vehicleDetail(p,a){return runFlowSync(vehicleDetailFlow(p,a,deps),{store});}
 // vehicles.history: the shared flow (VC-ADR-046 phase 2b) — the Node core runs the same one
 function vehicleHistory(p){return runFlowSync(vehicleHistoryFlow(p),{store});}
 function vehicleUpdate(p,a){
  const idValue=need(p.vehicleId,'VEHICLE_ID');
  return store.withLock(()=>{
   // expectedVersion was checked against a read but the write had no precondition, so two
   // updates with the same expectedVersion could both land (lost update). Now ONE guarded commit.
   const [read]=readAll([{kind:'versioned',name:'vc_vehicles',filter:{vehicle_id:idValue}}]);
   const v=read&&read.row;if(!v||v.status!=='ACTIVE')throw new Error('VEHICLE_NOT_ACTIVE');
   const version=Number(v.version);
   if(!Number.isInteger(p.expectedVersion)||p.expectedVersion!==version)throw new Error('VERSION_CONFLICT');
   const patch={updated_at:now(),updated_by:a.userId,version:version+1};
   for(const [client,field] of [['brand','make'],['model','model'],['color','color'],['plateType','plate_type'],['vehicleType','vehicle_type']]){
    if(p[client]!==undefined)patch[field]=need(p[client],client);
   }
   if(p.stickerCategory!==undefined)patch.sticker_category=stickerCategory(p.stickerCategory);
   if(p.ownerUserId!==undefined){
    const owner=store.one('vc_users',{user_id:need(p.ownerUserId,'OWNER_USER_ID')});
    if(!owner||owner.status!=='ACTIVE')throw new Error('OWNER_NOT_FOUND');
    patch.owner_user_id=owner.user_id;
   }
   if(p.plate!==undefined||p.province!==undefined){
    const [plate,province]=vehicleBusinessKey(p.plate??v.plate_normalized,p.province??v.province_code).split('|');
    if(activeByPlate(store,plate,province).some(x=>x.vehicle_id!==idValue))
     throw new Error('DUPLICATE_VEHICLE');
    patch.plate_normalized=plate;patch.province_code=province;
   }
   try{writeAll([{op:'update',table:'vc_vehicles',key:{vehicle_id:idValue},fields:patch,...(read.version?{ifVersion:read.version}:{})},
    {op:'insert',table:'vc_change_audit',data:{audit_id:id(),actor_id:a.userId,entity_type:'vehicle',entity_id:idValue,action:'VEHICLE_UPDATED',
     redacted_summary:'VEHICLE_UPDATED',correlation_id:id().slice(0,16),created_at:now()}}]);}
   catch(error){if(error&&error.message==='WRITE_CONFLICT')throw new Error('VERSION_CONFLICT');throw error;}
   return {vehicleId:idValue,version:version+1};
  });
 }
 function vehicleCancel(p,a){
  const vehicleId=need(p.vehicleId,'VEHICLE_ID');
  return store.withLock(()=>{
   const v=activeVehicle(vehicleId);assertVehicleTransition(v.status,'INACTIVE');
   const retention=Number(store.one('vc_settings',{key:'retention_days'})?.value);
   if(!Number.isSafeInteger(retention)||retention<1)throw new Error('RETENTION_POLICY_NOT_CONFIGURED');
   store.update('vc_vehicles',{vehicle_id:vehicleId},{status:'INACTIVE',version:Number(v.version)+1,updated_at:now(),updated_by:a.userId});
   for(const q of store.list('vc_qr_tokens',{vehicle_id:vehicleId}).filter(x=>x.status==='ACTIVE'))
    store.update('vc_qr_tokens',{qr_id:q.qr_id},{status:'REVOKED',revoked_at:now(),revoked_by:a.userId,revoke_reason:QR_SYSTEM_REASONS.cancel,revoke_note:''});
   store.insert('vc_retention_jobs',{job_id:id(),vehicle_id:vehicleId,due_at:new Date(Date.parse(now())+retention*86400000).toISOString(),
    status:'WAITING_RETENTION',approved_by:'',approved_at:'',attempts:0,last_error:'',legal_hold:false,created_at:now(),updated_at:now()});
   audit(a,'vehicle',vehicleId,'VEHICLE_CANCELLED');
   return {vehicleId,status:'INACTIVE'};
  });
 }
 function contactRead(p,a){return runFlowSync(contactReadFlow(p,a,deps),{store});}
 function contactUpdate(p,a){
  const v=activeVehicle(p.vehicleId);
  return store.withLock(()=>{
   const list=store.list('vc_vehicle_contacts',{vehicle_id:v.vehicle_id}).filter(x=>x.status==='ACTIVE'&&x.is_primary===true);
   if(list.length!==1)throw new Error('PRIMARY_CONTACT_INVARIANT');
   const patch={updated_at:now()};
   if(p.contactName!==undefined)patch.display_name=need(p.contactName,'CONTACT_NAME');
   if(p.contactPhone!==undefined)patch.phone_e164=phone(p.contactPhone);
   if(Object.keys(patch).length===1)throw new Error('NO_CHANGES');
   store.update('vc_vehicle_contacts',{contact_id:list[0].contact_id},patch);audit(a,'vehicle',v.vehicle_id,'CONTACT_UPDATED');
   return {vehicleId:v.vehicle_id,updated:true};
  });
 }
 function changeSubmit(p,a){
  const v=activeVehicle(p.vehicleId);
  if(!a||!(v.owner_user_id===a.userId||a.permissions.includes('vehicle.update')))throw new Error('OWNERSHIP_NOT_VERIFIED');
  const delta={};
  for(const f of ['contactName','contactPhone','brand','model','color'])if(p[f]!==undefined)delta[f]=f==='contactPhone'?phone(p[f]):need(p[f],f);
  if(!Object.keys(delta).length)throw new Error('NO_CHANGES');
  const reqId=id();
  store.sequence(()=>{store.insert('vc_change_requests',{change_id:reqId,vehicle_id:v.vehicle_id,proposed_delta:JSON.stringify(delta),
   status:'PENDING',submitted_by:a.userId,submitted_at:now(),reviewed_by:'',reviewed_at:''});audit(a,'change',reqId,'CHANGE_SUBMITTED')});
  return {requestId:reqId,status:'PENDING'};
 }
 function changePending(p){
  const items=store.list('vc_change_requests',{status:'PENDING'})
   .map(r=>({requestId:r.change_id,vehicleId:r.vehicle_id,submittedAt:r.submitted_at,proposedDelta:JSON.parse(r.proposed_delta)}));
  return paginate(items,p,{defaultLimit:50,maxLegacyLimit:100});
 }
 // one list row shape for the owner's list and the admin registry (minimal, non-PII fields)
 const listRow=v=>({vehicleId:v.vehicle_id,plate:v.plate_normalized,province:v.province_code,vehicleType:v.vehicle_type,
  brand:v.make,model:v.model,color:v.color,stickerCategory:v.sticker_category||'',status:v.status,version:Number(v.version)});
 function vehicleListMine(p,a){
  // OWNER-scoped read: filter strictly by the server session identity, never a client-supplied owner id.
  // Single bounded snapshot read; no cross-sheet join (minimal vehicle fields only).
  const items=store.list('vc_vehicles',{owner_user_id:String(a.userId),status:'ACTIVE'})
   .map(listRow);
  return paginate(items,p,{defaultLimit:50,maxLegacyLimit:100});
 }
 // vehicles.list (admin registry / QR print, filters) lives in VehicleListOperations.js (VC-ADR-042)
 function changeListMine(p,a){
  const items=store.list('vc_change_requests',{submitted_by:String(a.userId)})
   .map(r=>({requestId:r.change_id,vehicleId:r.vehicle_id,status:r.status,submittedAt:r.submitted_at,
    reviewedAt:r.reviewed_at,proposedDelta:JSON.parse(r.proposed_delta)}));
  return paginate(items,p,{defaultLimit:50,maxLegacyLimit:100});
 }
 function resolveQr(p,a){return runFlowSync(qrResolveFlow(p,a,deps),{store});}
 function manageQr(p,a,mode){
  const vehicleId=need(p.vehicleId,'VEHICLE_ID');
  const why=qrReason(mode,p.reason,p.note); // VC-ADR-036: every QR change carries a reason
  return store.withLock(()=>{
   activeVehicle(vehicleId);
   const active=store.list('vc_qr_tokens',{vehicle_id:vehicleId}).filter(q=>q.status==='ACTIVE');
   if(active.length>1)throw new Error('MULTIPLE_ACTIVE_QR');
   if(mode==='issue'&&active.length)throw new Error('QR_ALREADY_ACTIVE');
   if(mode==='revoke'&&!active.length)return {vehicleId,revoked:false};
   for(const row of active)store.update('vc_qr_tokens',{qr_id:row.qr_id},{status:'REVOKED',revoked_at:now(),
    revoked_by:a.userId,revoke_reason:why.reason,revoke_note:why.note});
   if(mode==='revoke'){audit(a,'qr',vehicleId,'QR_REVOKED');return {vehicleId,revoked:true};}
   const token=id(),qrId=id();
   store.insert('vc_qr_tokens',{qr_id:qrId,vehicle_id:vehicleId,token_digest:security.sha256(token),qr_token:token,issued_at:now(),
    revoked_at:'',issued_by:a.userId,reason:why.reason,issue_note:why.note,
    replaces_qr_id:mode==='replace'&&active[0]?active[0].qr_id:'',status:'ACTIVE'});
   audit(a,'qr',vehicleId,mode==='replace'?'QR_REPLACED':'QR_ISSUED');
   return {vehicleId,qrId,token};
  });
 }
 const qrHistory=createQrHistory({store,need});
 const qrExport=createQrExport({store,need,id,now});
 return Object.freeze({
  'registrations.submit':registrationSubmit,'registrations.listPending':registrationPending,
  'registrations.detail':registrationDetail,'registrations.review':registrationReview,
  'vehicles.lookup':vehicleLookup,'vehicles.detail':vehicleDetail,'vehicles.update':vehicleUpdate,
  'vehicles.cancel':vehicleCancel,'vehicles.history':vehicleHistory,'vehicles.listMine':vehicleListMine,
  'contacts.read':contactRead,'contacts.update':contactUpdate,
  'changes.submit':changeSubmit,'changes.listPending':changePending,'changes.review':changeReview,'changes.listMine':changeListMine,
  'qr.resolve':resolveQr,'qr.issue':(p,a)=>manageQr(p,a,'issue'),'qr.history':qrHistory,'qr.export':qrExport,
  'qr.revoke':(p,a)=>manageQr(p,a,'revoke'),'qr.replace':(p,a)=>manageQr(p,a,'replace')
 });
}
