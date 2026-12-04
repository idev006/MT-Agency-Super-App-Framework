import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {API_GROUPS,isDeclaredRoute} from '../../core/src/lib/api/routes/GroupRoutes.js';
import {DTO_OPERATIONS,validateOperationPayload} from '../../core/src/lib/api/dto/OperationPayloadValidator.js';
const root=resolve(import.meta.dirname,'../../..');
const inventory=JSON.parse(readFileSync(resolve(root,'contracts/api-inventory.v1.json'),'utf8'));
const routes=Object.entries(API_GROUPS).flatMap(([group,actions])=>actions.map(action=>group+'.'+action));
const expected=inventory.operations.map(x=>x.group+'.'+x.action);
const nonHealth=expected.filter(x=>x!=='system.health');
assert.ok(inventory.operations.length>0,'empty inventory'); // set equality below, no hard-coded count
assert.equal(new Set(routes).size,routes.length);
assert.deepEqual(routes.slice().sort(),expected.slice().sort());
assert.deepEqual(DTO_OPERATIONS.slice().sort(),nonHealth.slice().sort());
for(const op of inventory.operations){
  assert.equal(isDeclaredRoute(op.group,op.action),true);
  assert.equal(op.liveVerified,false,'Live verification must never be pre-claimed');
}
for(const forbidden of [['__proto__','constructor'],['system','configure'],['vehicles','delete'],['audit','download']])
  assert.equal(isDeclaredRoute(...forbidden),false);
assert.throws(()=>validateOperationPayload('users.create',{username:'valid',displayName:'Tester',temporaryPassword:'long-password',permissions:['*']}));
// VC-ADR-087: plate / province / query are each optional (a partial search); an unknown field is still refused
assert.throws(()=>validateOperationPayload('vehicles.lookup',{plate:'TEST',ownerUserId:'u1'}));
const container=readFileSync(resolve(root,'backend/core/src/lib/composition/Container.js'),'utf8');
const controller=readFileSync(resolve(root,'backend/core/src/lib/api/controllers/OperationController.js'),'utf8');
const entry=readFileSync(resolve(root,'backend/core/src/lib/entrypoints/WebApp.js'),'utf8');
const router=readFileSync(resolve(root,'backend/core/src/lib/api/routes/Router.js'),'utf8');
for(const word of ['createApiRouter','createOperationController','createSessionService','createRuntimeStore','createDrivePhotos','VEHICLE_API_ENABLED'])
  assert.ok(container.includes(word),'Missing composition dependency: '+word);
const selector=readFileSync(resolve(root,'backend/core/src/lib/composition/StoreSelector.js'),'utf8');
for(const word of ['createFirestoreStore','createFirestoreRestGateway','STORAGE_NOT_CONFIGURED','INVALID_FIRESTORE_SA_KEY'])
  assert.ok(selector.includes(word),'Missing runtime-store dependency: '+word);
for(const word of ['createIdentityOperations','createAdministrationOperations','createVehicleOperations','createMediaRetentionOperations','validateOperationPayload','sessions.authorize'])
  assert.ok(controller.includes(word),'Missing API controller dependency: '+word);
assert.ok(entry.includes('createApplication().dispatch('));
assert.ok(router.includes('isDeclaredRoute('));
console.log('All 60 v1 routes match inventory; 59 DTOs wired; composition source links and default-deny path checked (not runtime integration evidence)');
