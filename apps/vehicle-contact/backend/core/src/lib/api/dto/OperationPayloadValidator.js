// Operation-level request DTO gate; never trust unlisted client-controlled fields.
// Type codes: s=non-empty bounded string, x=credential/large string, n=integer, b=boolean, a=array, o=object.
const SCHEMAS={
 'system.config.get':[{},{}],
 'system.config.update':[{values:'o'},{}],
 'system.reset.preview':[{},{keepUsers:'b',keepCampaigns:'b'}],
 'system.reset.execute':[{confirmation:'s',password:'s',planDigest:'s'},{keepUsers:'b',keepCampaigns:'b'}],
 // VC-ADR-068
 'system.mode':[{},{}],
 'system.lifecycle.preview':[{kind:'s'},{setId:'s'}],
 'system.lifecycle.requestCode':[{kind:'s',planDigest:'s',password:'x'},{setId:'s'}],
 'system.lifecycle.start':[{kind:'s',planDigest:'s',confirmation:'s',code:'s'},{demoPassword:'x',setId:'s'}],
 'system.lifecycle.status':[{runId:'s'},{}],
 'system.ownerEmail.get':[{},{}],
 // VC-ADR-078 PR 3: the backup sets (data owner, read only)
 'system.backup.list':[{},{}],
 'system.backup.compare':[{date:'s',table:'s'},{}],
 // VC-ADR-078 PR 4: put chosen rows back from a set (data owner; password on the write)
 'system.backup.restorePreview':[{date:'s',table:'s',ids:'a'},{}],
 'system.backup.restoreRows':[{date:'s',table:'s',ids:'a',planDigest:'s',password:'x'},{}],
 // VC-ADR-082: back up now (a job; confirm must be true)
 'system.backup.now':[{confirm:'b'},{}],
 // VC-ADR-083: ปิดปรับปรุงระบบ (message up to 500 characters: checked by MaintenancePolicy)
 'system.maintenance.status':[{},{}],
 'system.maintenance.set':[{startsAt:'s',endsAt:'s',message:'x'},{}],
 'system.maintenance.clear':[{},{}],
 'system.ownerEmail.requestChange':[{password:'x',newEmail:'s'},{}],
 'system.ownerEmail.confirmChange':[{oldCode:'s',newCode:'s'},{}],
 'auth.login':[{username:'s',password:'x'},{}],
 'auth.googleLogin':[{idToken:'x'},{}],
 'auth.changePassword':[{oldPassword:'x',newPassword:'x'},{}],
 'auth.logout':[{},{}],
 'auth.session':[{},{}],
 'auth.linkGoogle':[{password:'x',idToken:'x'},{}],
 'users.create':[{username:'s',displayName:'s',temporaryPassword:'x'},{organizationId:'s'}],
 'users.list':[{}, {limit:'n',page:'n',pageSize:'n',status:'s',role:'s',q:'s'}],
 'users.update':[{userId:'s'},{displayName:'s',organizationId:'s'}],
 'users.suspend':[{userId:'s'},{}],
 'users.reactivate':[{userId:'s'},{}],
 'users.resetPassword':[{userId:'s',temporaryPassword:'x'},{}],
 'users.assignRoles':[{userId:'s',roles:'a'},{}],
 'organizations.list':[{}, {limit:'n',page:'n',pageSize:'n',status:'s',type:'s',q:'s'}],
 'organizations.create':[{name:'s',type:'s'},{parentId:'s'}],
 'organizations.update':[{organizationId:'s'},{name:'s',parentId:'s'}],
 'organizations.disable':[{organizationId:'s'},{}],
 'organizations.enable':[{organizationId:'s'},{}],
 'campaigns.create':[{startsAt:'s',endsAt:'s',maxSubmissions:'n'},{name:'s',publicIntake:'b'}],
 'campaigns.list':[{}, {limit:'n',page:'n',pageSize:'n',state:'s',q:'s'}],
 'campaigns.validate':[{campaignToken:'s'},{}],
 'registrations.status':[{receiptCode:'s',phoneLast4:'s'},{}], // VC-ADR-071 PR 3 (UC-REG-04), public
 'owners.activate':[{receiptCode:'s',phone:'s',newPassword:'s'},{}], // VC-ADR-086 (UC-OWNER-02), public
 'campaigns.revoke':[{campaignId:'s'},{}],
 'references.registration':[{},{}],
 'registrations.submit':[{campaignToken:'s',plate:'s',province:'s',plateType:'s',vehicleType:'s',
   brand:'s',model:'s',color:'s',organizationId:'s',relationship:'s',contactName:'s',contactPhone:'s',
   photos:'a',idempotencyKey:'s'},{referenceVersion:'s',stickerCategory:'s'}],
 'registrations.listPending':[{}, {limit:'n',page:'n',pageSize:'n',receiptCode:'s',plate:'s'}], // MASTER_PLAN phase 1.2: search by receipt or plate
 'registrations.detail':[{requestId:'s'},{}],
 'registrations.review':[{requestId:'s',decision:'s'},{platePhotoVerified:'b',stickerCategory:'s',reason:'s'}],
 'registrations.photo':[{requestId:'s',photoId:'s'},{}],
 'vehicles.photo':[{vehicleId:'s',photoId:'s'},{}],
 'vehicles.lookup':[{},{plate:'s',province:'s',query:'s'}], // partial search: BRIEF_SMART_VEHICLE_SEARCH_20261204
 'vehicles.detail':[{vehicleId:'s'},{}],
 'vehicles.update':[{vehicleId:'s',expectedVersion:'n'},
   {plate:'s',province:'s',plateType:'s',vehicleType:'s',brand:'s',model:'s',color:'s',ownerUserId:'s',stickerCategory:'s'}],
 'vehicles.cancel':[{vehicleId:'s'},{}],
 'vehicles.history':[{vehicleId:'s'},{}],
 'vehicles.listMine':[{}, {limit:'n',page:'n',pageSize:'n'}],
 'vehicles.list':[{}, {limit:'n',page:'n',pageSize:'n',organizationId:'s',stickerCategory:'s',printState:'s',plate:'s',withFilterOptions:'b'}],
 'contacts.read':[{vehicleId:'s'},{}],
 'contacts.update':[{vehicleId:'s'},{contactName:'s',contactPhone:'s'}],
 'changes.submit':[{vehicleId:'s'},{contactName:'s',contactPhone:'s',brand:'s',model:'s',color:'s'}],
 'changes.listPending':[{}, {limit:'n',page:'n',pageSize:'n'}],
 'changes.review':[{requestId:'s',decision:'s'},{reason:'s'}],
 'changes.listMine':[{}, {limit:'n',page:'n',pageSize:'n'}],
 'qr.resolve':[{token:'s'},{}],
 'qr.issue':[{vehicleId:'s',reason:'s'},{note:'s'}],
 'qr.revoke':[{vehicleId:'s',reason:'s'},{note:'s'}],
 'qr.replace':[{vehicleId:'s',reason:'s'},{note:'s'}],
 'qr.history':[{vehicleId:'s'},{}],
 'qr.export':[{vehicleIds:'a'},{}],
 'qr.markPrinted':[{vehicleIds:'a'},{}],
 'photos.upload':[{campaignToken:'s',slot:'s',base64Image:'x',mimeType:'s'},{}],
 'photos.list':[{vehicleId:'s'},{}],
 'photos.replace':[{vehicleId:'s',slot:'s',base64Image:'x',mimeType:'s'},{}],
 'retention.listDue':[{}, {limit:'n',page:'n',pageSize:'n'}],
 'retention.listExecutable':[{}, {limit:'n',page:'n',pageSize:'n'}],
 'retention.approve':[{jobId:'s'},{}],
 'retention.execute':[{jobId:'s'},{}],
 'retention.jobStatus':[{jobId:'s'},{}],
 'audit.query':[{}, {vehicleId:'s',limit:'n',page:'n',pageSize:'n'}],
 // UC-ADMIN-13 (VC-ADR-090): kinds = some of LOOKUP / CHANGE / LOGIN (checked by the use case)
 'audit.userActivity':[{userId:'s'}, {kinds:'a',limit:'n',page:'n',pageSize:'n'}],
 'audit.userActivityReport':[{userId:'s'}, {kinds:'a',from:'s',to:'s',reference:'s'}],
 'audit.vehicleAccessReport':[{plate:'s',province:'s'}, {from:'s',to:'s',reference:'s'}],
 'audit.verifyActivityReport':[{sha256:'s'}, {}],
 'audit.export':[{}, {vehicleId:'s',limit:'n'}]
};
export const DTO_SCHEMAS=Object.freeze(SCHEMAS);
export const DTO_OPERATIONS=Object.freeze(Object.keys(SCHEMAS));
export function validateOperationPayload(operation,payload){
 const spec=SCHEMAS[operation];
 if(!spec||!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('INVALID_REQUEST');
 const [required,optional]=spec,all={...required,...optional};
 for(const key of Object.keys(required))if(!Object.prototype.hasOwnProperty.call(payload,key))throw new Error('INVALID_REQUEST');
 for(const [key,value] of Object.entries(payload)){
  const kind=all[key];
  if(!kind)throw new Error('INVALID_REQUEST');
  if(kind==='s'&&(typeof value!=='string'||!value.trim()||value.length>256))throw new Error('INVALID_REQUEST');
  if(kind==='x'&&(typeof value!=='string'||!value.length||value.length>7*1024*1024))throw new Error('INVALID_REQUEST');
  if(kind==='n'&&(!Number.isSafeInteger(value)||value<0))throw new Error('INVALID_REQUEST');
  if(kind==='b'&&typeof value!=='boolean')throw new Error('INVALID_REQUEST');
  if(kind==='a'&&!Array.isArray(value))throw new Error('INVALID_REQUEST');
  if(kind==='o'&&(!value||typeof value!=='object'||Array.isArray(value)))throw new Error('INVALID_REQUEST');
 }
 if(operation==='registrations.submit'){
  if(payload.photos.length!==5||payload.photos.some(x=>!x||typeof x!=='object'||Array.isArray(x)
   ||Object.keys(x).some(k=>!['slot','photoId'].includes(k))
   ||typeof x.slot!=='string'||typeof x.photoId!=='string'||!x.photoId))
   throw new Error('INVALID_REQUEST');
 }
 if(operation==='users.assignRoles'&&(!payload.roles.length||payload.roles.length>5
  ||payload.roles.some(x=>typeof x!=='string')))throw new Error('INVALID_REQUEST');
 return payload;
}
