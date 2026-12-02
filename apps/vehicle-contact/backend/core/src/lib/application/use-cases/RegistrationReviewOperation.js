import {runFlowSync} from '../flows/FlowRunner.js';
import {organizeVehiclePhotosFlow} from '../flows/PhotoLayoutFlow.js';
import {activeByPlate} from './StoreBatch.js';
// registrations.review as its own module (VC-ADR-077: split out of VehicleOperations.js, behaviour unchanged).
export function createRegistrationReview({store,security,need,now,id,readAll,writeAll,audit,drivePhotos=null}){
 // limit 1 = THE newest row under either port ordering (Sheets returns the window ascending,
 // Firestore descending; the old .at(-1) on a 20-row window picked the OLDEST on Firestore).
 const latestJournal=(operation,entityId)=>store.listNewest('vc_operation_journal',{operation,entity_id:entityId},1)[0]||null;
 const parseJournal=row=>{try{return JSON.parse(row?.detail_json||'{}');}catch{return {};}};
 const reviewStatus=decision=>decision==='APPROVE'?'APPROVED':'REJECTED';
 const reviewAction=decision=>decision==='APPROVE'?'REGISTRATION_APPROVED':'REGISTRATION_REJECTED';
 const reviewToken=(eventId,requestId)=>security.deriveSecret('registration-review:'+eventId+':'+requestId);
 function ensureReviewAudit(detail){
  if(!store.one('vc_change_audit',{audit_id:detail.auditId}))audit({userId:detail.actorId},'registration',detail.requestId,
   reviewAction(detail.decision),{auditId:detail.auditId,correlationId:detail.correlationId});
 }
 function reviewResult(request,journal,detail){
  const result={requestId:request.request_id,vehicleId:request.vehicle_id,status:reviewStatus(detail.decision)};
  if(detail.decision==='APPROVE'){
   const token=reviewToken(journal.event_id,request.request_id),qr=store.one('vc_qr_tokens',{qr_id:detail.qrId});
   if(!qr||qr.vehicle_id!==request.vehicle_id||qr.status!=='ACTIVE'||qr.token_digest!==security.sha256(token))throw new Error('OPERATION_RECOVERY_REQUIRED');
   result.qrToken=token;result.qrId=detail.qrId;
  }
  return result;
 }
 function completeReviewState(request,app,journal,detail){
  if(request.status!==reviewStatus(detail.decision))return false;
  if(detail.decision==='REJECT')return true;
  const vehicle=store.one('vc_vehicles',{vehicle_id:request.vehicle_id});
  const contacts=store.list('vc_vehicle_contacts',{vehicle_id:request.vehicle_id},10).filter(x=>x.status==='ACTIVE');
  const photos=store.list('vc_vehicle_photos',{vehicle_id:request.vehicle_id},10).filter(x=>x.status==='ACTIVE');
  const qr=store.one('vc_qr_tokens',{qr_id:detail.qrId}),token=reviewToken(journal.event_id,request.request_id);
  const expectedPhotos=(app.photos||[]).map(x=>x.photoId).sort(),actualPhotos=photos.map(x=>x.photo_id).sort();
  return !!vehicle&&vehicle.status==='ACTIVE'&&contacts.length===1
   &&JSON.stringify(expectedPhotos)===JSON.stringify(actualPhotos)
   &&!!qr&&qr.vehicle_id===request.vehicle_id&&qr.status==='ACTIVE'&&qr.token_digest===security.sha256(token);
 }
 function rollbackReviewPartial(request){
  const errors=[],attempt=fn=>{try{fn();}catch(error){errors.push(String(error?.message||'COMPENSATION_FAILED').slice(0,64));}};
  for(const row of store.list('vc_qr_tokens',{vehicle_id:request.vehicle_id},10))attempt(()=>store.remove('vc_qr_tokens',{qr_id:row.qr_id}));
  for(const row of store.list('vc_vehicle_photos',{vehicle_id:request.vehicle_id},10))attempt(()=>store.remove('vc_vehicle_photos',{photo_id:row.photo_id}));
  for(const row of store.list('vc_vehicle_contacts',{vehicle_id:request.vehicle_id},10))attempt(()=>store.remove('vc_vehicle_contacts',{contact_id:row.contact_id}));
  if(store.one('vc_vehicles',{vehicle_id:request.vehicle_id}))attempt(()=>store.remove('vc_vehicles',{vehicle_id:request.vehicle_id}));
  const current=store.one('vc_registration_requests',{request_id:request.request_id});
  if(current&&current.status!=='PENDING_APPROVAL')attempt(()=>store.update('vc_registration_requests',{request_id:request.request_id},{status:'PENDING_APPROVAL',reviewed_by:'',reviewed_at:''}));
  return errors;
 }
 function applyReview(journal,detail,request,app){
  let terminalApplied=false;
  try{
   if(detail.decision==='APPROVE'){
    if(activeByPlate(store,app.plate_normalized,app.province_code).some(v=>v.vehicle_id!==request.vehicle_id))throw new Error('DUPLICATE_VEHICLE');
    store.insert('vc_vehicles',{vehicle_id:request.vehicle_id,plate_normalized:app.plate_normalized,province_code:app.province_code,
     vehicle_type:app.vehicle_type,make:app.make,model:app.model,color:app.color,status:'ACTIVE',version:1,
     created_at:now(),updated_at:now(),created_by:detail.actorId,updated_by:detail.actorId,plate_type:app.plate_type,organization_id:app.organization_id,sticker_category:detail.stickerCategory||''});
    store.insert('vc_vehicle_contacts',{contact_id:detail.contactId,vehicle_id:request.vehicle_id,display_name:app.contactName,phone_e164:app.contactPhone,
     relationship:app.relationship,is_primary:true,status:'ACTIVE',verified_at:now(),created_at:now(),updated_at:now()});
    for(const f of app.photos)store.insert('vc_vehicle_photos',{photo_id:f.photoId,vehicle_id:request.vehicle_id,
     slot:f.slot,storage_ref:f.storageRef,mime_type:f.mimeType,size_bytes:f.sizeBytes,status:'ACTIVE',version:1,created_at:now()});
    const token=reviewToken(journal.event_id,request.request_id);
    store.insert('vc_qr_tokens',{qr_id:detail.qrId,vehicle_id:request.vehicle_id,token_digest:security.sha256(token),qr_token:token,
     issued_at:now(),revoked_at:'',issued_by:detail.actorId,reason:'REGISTRATION_APPROVED',status:'ACTIVE'});
   }
   store.update('vc_registration_requests',{request_id:request.request_id},{status:reviewStatus(detail.decision),reviewed_by:detail.actorId,reviewed_at:now()});
   terminalApplied=true;ensureReviewAudit(detail);
   store.update('vc_operation_journal',{event_id:journal.event_id},{status:'APPLIED'});
   return reviewResult(store.one('vc_registration_requests',{request_id:request.request_id}),journal,detail);
  }catch(error){
   if(terminalApplied){
    try{store.update('vc_operation_journal',{event_id:journal.event_id},{status:'RECOVERY_REQUIRED',detail_json:JSON.stringify({...detail,recovery:{stage:'TERMINAL_STATE_APPLIED'}})});}catch{}
    throw new Error('OPERATION_RECOVERY_REQUIRED');
   }
   const errors=rollbackReviewPartial(request);
   try{store.update('vc_operation_journal',{event_id:journal.event_id},{status:errors.length?'RECOVERY_REQUIRED':'ROLLED_BACK',
    detail_json:JSON.stringify({...detail,recovery:{stage:'REVIEW_WRITES',errors}})});}catch{errors.push('JOURNAL_UPDATE_FAILED');}
   if(errors.length)throw new Error('OPERATION_RECOVERY_REQUIRED');
   throw error;
  }
 }
 function registrationReview(p,a){
  const requestId=need(p.requestId,'REQUEST_ID');
  if(!['APPROVE','REJECT'].includes(p.decision))throw new Error('INVALID_DECISION');
  // C4 (2026-11-24, live V62): APPROVE ∥ REJECT both committed (request update had no precondition)
  // → REJECTED request with an ACTIVE vehicle + QR. The request is now read WITH its version and the
  // commit is guarded by it; a WRITE_CONFLICT re-runs the review (replay same decision / refuse other).
  for(let attempt=1;;attempt++){
   let result;
   try{result=reviewOnce();}
   catch(error){if(!error||error.message!=='WRITE_CONFLICT')throw error;if(attempt>=3)throw new Error('BUSY');continue;}
   // VC-ADR-050: the approved vehicle's photos go into its own Drive folder (best effort: never undoes the approval)
   if(p.decision==='APPROVE'&&result&&result.vehicleId&&drivePhotos&&typeof drivePhotos.organize==='function')
    try{runFlowSync(organizeVehiclePhotosFlow(result.vehicleId),{store,media:drivePhotos});}catch(_){/* PR C's job catches up */}
   return result;
  }
  function reviewOnce(){
  return store.withLock(()=>{
   // W1: request + latest journal (+ vehicles for the duplicate check) in ONE parallel round.
   const decision=p.decision;
   let [versioned,journals,vehicles]=readAll([
    {kind:'versioned',name:'vc_registration_requests',filter:{request_id:requestId}},
    // Newest-first (DESC) query: the live DB only has the DESC composite index for this
    // filter; an ASC orderBy fails FAILED_PRECONDITION (the V57 regression).
    {kind:'newest',name:'vc_operation_journal',filter:{operation:'registrations.review',entity_id:requestId},limit:1},
    ...(decision==='APPROVE'?[{kind:'list',name:'vc_vehicles'}]:[])]);
   let r=versioned&&versioned.row;
   if(!r)throw new Error('INVALID_REQUEST_STATE');
   const app=JSON.parse(r.application_json),previous=journals[0]||null,prior=parseJournal(previous);
   if(decision==='APPROVE'&&p.platePhotoVerified!==true)throw new Error('PLATE_PHOTO_NOT_VERIFIED');
   if(previous&&['PREPARED','RECOVERY_REQUIRED'].includes(previous.status)){
    if(prior.decision!==decision)throw new Error('OPERATION_RECOVERY_REQUIRED');
    if(completeReviewState(r,app,previous,prior)){
     ensureReviewAudit(prior);store.update('vc_operation_journal',{event_id:previous.event_id},{status:'APPLIED'});
     return reviewResult(r,previous,prior);
    }
    const errors=rollbackReviewPartial(r);
    if(errors.length){
     try{store.update('vc_operation_journal',{event_id:previous.event_id},{status:'RECOVERY_REQUIRED',detail_json:JSON.stringify({...prior,recovery:{stage:'RESTART_CLEANUP',errors}})});}catch{}
     throw new Error('OPERATION_RECOVERY_REQUIRED');
    }
    r=store.one('vc_registration_requests',{request_id:requestId});
    if(!r||r.status!=='PENDING_APPROVAL')throw new Error('OPERATION_RECOVERY_REQUIRED');
    return applyReview(previous,prior,r,app);
   }
   if(previous&&previous.status==='APPLIED'&&prior.decision===decision){
    if(!completeReviewState(r,app,previous,prior))throw new Error('OPERATION_RECOVERY_REQUIRED');
    ensureReviewAudit(prior);return reviewResult(r,previous,prior);
   }
   if(r.status!=='PENDING_APPROVAL')throw new Error('INVALID_REQUEST_STATE');
   const eventId=id(),detail={operation:'registrations.review',requestId,vehicleId:r.vehicle_id,decision,actorId:a.userId,
    contactId:id(),qrId:decision==='APPROVE'?id():'',auditId:id(),correlationId:id().slice(0,16),stickerCategory:p.stickerCategory||app.sticker_category||''};
   return commitReview(eventId,detail,r,app,vehicles||[],versioned.version);
  });
  }
 }
 // W1 fresh review: every write in ONE all-or-nothing commit — nothing partial to compensate.
 // A concurrent approval of the same request collides on the vehicle/QR create preconditions,
 // so only one approval can ever land.
 function commitReview(eventId,detail,request,app,vehicles,requestVersion){
  const at=now(),approve=detail.decision==='APPROVE',token=approve?reviewToken(eventId,request.request_id):'';
  if(approve&&vehicles.some(v=>v.vehicle_id!==request.vehicle_id&&v.plate_normalized===app.plate_normalized&&v.province_code===app.province_code&&v.status==='ACTIVE'))
   throw new Error('DUPLICATE_VEHICLE');
  const writes=[{op:'insert',table:'vc_operation_journal',data:{event_id:eventId,operation:'registrations.review',entity_id:request.request_id,
   actor_id:detail.actorId,status:'APPLIED',detail_json:JSON.stringify(detail),created_at:at}}];
  if(approve){
   writes.push({op:'insert',table:'vc_vehicles',data:{vehicle_id:request.vehicle_id,plate_normalized:app.plate_normalized,province_code:app.province_code,
    vehicle_type:app.vehicle_type,make:app.make,model:app.model,color:app.color,status:'ACTIVE',version:1,
    created_at:at,updated_at:at,created_by:detail.actorId,updated_by:detail.actorId,plate_type:app.plate_type,organization_id:app.organization_id,sticker_category:detail.stickerCategory||''}});
   writes.push({op:'insert',table:'vc_vehicle_contacts',data:{contact_id:detail.contactId,vehicle_id:request.vehicle_id,display_name:app.contactName,
    phone_e164:app.contactPhone,relationship:app.relationship,is_primary:true,status:'ACTIVE',verified_at:at,created_at:at,updated_at:at}});
   for(const f of app.photos)writes.push({op:'insert',table:'vc_vehicle_photos',data:{photo_id:f.photoId,vehicle_id:request.vehicle_id,
    slot:f.slot,storage_ref:f.storageRef,mime_type:f.mimeType,size_bytes:f.sizeBytes,status:'ACTIVE',version:1,created_at:at}});
   writes.push({op:'insert',table:'vc_qr_tokens',data:{qr_id:detail.qrId,vehicle_id:request.vehicle_id,token_digest:security.sha256(token),qr_token:token,
    issued_at:at,revoked_at:'',issued_by:detail.actorId,reason:'REGISTRATION_APPROVED',status:'ACTIVE'}});
  }
  writes.push({op:'update',table:'vc_registration_requests',key:{request_id:request.request_id},
   fields:{status:reviewStatus(detail.decision),reviewed_by:detail.actorId,reviewed_at:at},...(requestVersion?{ifVersion:requestVersion}:{})});
  if(approve)writes.push({op:'insert',table:'vc_change_audit',data:{audit_id:detail.auditId+'-v',actor_id:detail.actorId,entity_type:'vehicle',
   entity_id:request.vehicle_id,action:'REGISTRATION_APPROVED',redacted_summary:'REGISTRATION_APPROVED',correlation_id:detail.correlationId,created_at:at}});
  writes.push({op:'insert',table:'vc_change_audit',data:{audit_id:detail.auditId,actor_id:detail.actorId,entity_type:'registration',
   entity_id:request.request_id,action:reviewAction(detail.decision),redacted_summary:reviewAction(detail.decision),
   correlation_id:detail.correlationId,created_at:at}});
  try{writeAll(writes);}
  // A create collision means a concurrent review of this request committed first: re-read
  // (WRITE_CONFLICT) so the same decision replays and a different one is refused.
  catch(error){if(error&&error.message==='DUPLICATE_KEY')throw new Error('WRITE_CONFLICT');throw error;}
  const result={requestId:request.request_id,vehicleId:request.vehicle_id,status:reviewStatus(detail.decision)};
  if(approve){result.qrToken=token;result.qrId=detail.qrId;}
  return result;
 }
 return registrationReview;
}
