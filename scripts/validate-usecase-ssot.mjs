#!/usr/bin/env node
// Documentation governance only: validates UC API coverage and Mermaid source/preview consistency.
// DOES NOT claim Graphical Mermaid rendering, source semantics, production or live GAS acceptance.
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const file=p=>resolve(root,p),txt=p=>readFileSync(file(p),'utf8');
const fails=[],assert=(ok,msg)=>{if(!ok)fails.push(msg);};
const app='apps/vehicle-contact/';
const index=app+'docs/use-cases/';
const catalog=JSON.parse(txt(index+'catalog.json'));
const inventory=JSON.parse(txt(app+'contracts/api-inventory.v1.json'));
const policy=JSON.parse(txt(app+'contracts/api-permissions.v1.json'));
const schema=JSON.parse(txt(app+'schema/database.schema.json'));
const ops=inventory.operations.map(o=>o.group+'.'+o.action);
const known=new Set(ops),seen=new Map(),ids=new Set();
assert(catalog.cases.length>=20,'Sequence catalog lost use cases');
// VC-ADR-062: a use case is either API-backed (ops) or a job (jobs, no API operation); its status says how far it got
const STATUS={LIVE_DEV_API_SCOPE_VERIFIED_UAT_AND_RELEASE_OPEN:'**Status:** LIVE_DEV_API_SCOPE_VERIFIED; BROWSER_UAT_AND_PRODUCTION_GATES_OPEN',DESIGN_APPROVED_NOT_BUILT:'**Status:** DESIGN_APPROVED; NOT_BUILT',JOB_BUILT_NOT_RUN:'**Status:** JOB_BUILT; NOT_RUN_ON_LIVE_DATA',JOB_RUN_ONCE:'**Status:** JOB_RUN_ONCE; SYSTEM_INITIALIZED',API_BUILT_JOB_PENDING:'**Status:** API_BUILT; JOB_AND_SCREEN_PENDING',BUILT_OFFLINE_VERIFIED_LIVE_OPEN:'**Status:** BUILT; OFFLINE_VERIFIED; LIVE_PROOF_OPEN'};
// no hard-coded operation count: every inventory operation must be covered by a use case (seen.size===ops.length below)
assert(new Set(ops).size===ops.length,'Duplicate API inventory operation');
assert(policy.operations.length===ops.length,'Permission contract/inventory length drift');
assert(policy.operations.every(p=>known.has(p.operation)),'Unknown permission-contract operation');
// live evidence counts follow the inventory (no hard-coded totals): every operation is public or session-protected
const live=catalog.liveEvidence||{},publicOps=live.publicOperations||[];
assert(live.operations===ops.length,'Live evidence operation count must equal the inventory');
assert(publicOps.every(o=>known.has(o))&&live.sessionProtectedOperations+publicOps.length===ops.length,'Live evidence: public + session-protected operations must cover the inventory exactly');
// 2026-11-30 live guard check: the inventory's protected flag, the catalog's public list and the core's PUBLIC_OPERATIONS agree
// (system.health is answered before any session check, so it is public but not in PUBLIC_OPERATIONS)
for(const o of inventory.operations){const op=o.group+'.'+o.action;assert(o.protected===!publicOps.includes(op),'Inventory protected flag disagrees with the public list: '+op);}
const corePublic=(await import('../apps/vehicle-contact/backend/core/src/lib/api/controllers/OperationController.js')).PUBLIC_OPERATIONS;
assert(JSON.stringify([...corePublic,'system.health'].sort())===JSON.stringify([...publicOps].sort()),'Catalog public operations differ from the core PUBLIC_OPERATIONS (+ system.health)');
// P2 (2026-11-29): diagrams show the system that runs today — no retired runtime as a participant
const RETIRED=/\b(GAS API|GAS doPost|GAS Router|Sheets|Cloudflare|Worker gateway|LockService|ScriptLock)\b/i;
const indexDoc=txt(index+'README.md'),matrix=txt(app+'docs/traceability-matrix.md');
function lintDiagram(source,id){
 const lines=source.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 assert(lines[0]==='sequenceDiagram',id+': missing sequenceDiagram declaration');
 assert(lines.some(l=>l.startsWith('actor ')),id+': missing actor');
 assert(lines.filter(l=>l.startsWith('participant ')).length>=2,id+': insufficient participants');
 assert(lines.some(l=>/[-.]+>>/.test(l)),id+': no message exchange');
 const stack=[];let hasAlternate=false;
 for(const [i,line] of lines.entries()){
  if(/^(alt|opt|loop|par|critical|break)\s/.test(line)){
   stack.push({kind:line.split(/\s+/)[0],line:i+1});hasAlternate=true;
  } else if(/^else(?:\s|$)/.test(line)){
   assert(stack.length>0&&['alt','par'].includes(stack.at(-1).kind),id+': else outside alt/par at '+(i+1));
  } else if(line==='end'){
   assert(stack.length>0,id+': stray end at '+(i+1));
   if(stack.length)stack.pop();
  }
 }
 assert(!stack.length,id+': unclosed Mermaid block(s) '+stack.map(x=>x.kind+'@'+x.line).join(','));
 assert(hasAlternate,id+': no alternate/loop/failure branch');
}
for(const uc of catalog.cases){
 const id=uc.id;
 assert(/^UC-[A-Z]+-\d{2}$/.test(id),id+': invalid UC ID');
 assert(!ids.has(id),id+': duplicate UC ID');ids.add(id);
 assert(Array.isArray(uc.ops)&&(uc.ops.length||(Array.isArray(uc.jobs)&&uc.jobs.length)),id+': API operations (or jobs) missing');
 assert(uc.actor&&uc.pre&&uc.success&&uc.failure,id+': actor/pre/success/failure incomplete');
 assert(Object.hasOwn(STATUS,uc.status),id+': status must be one of '+Object.keys(STATUS).join(' / '));
 assert(uc.status!=='DESIGN_APPROVED_NOT_BUILT'||!uc.ops.length,id+': an API-backed use case cannot be NOT_BUILT once its operations exist');
 assert(Array.isArray(uc.tables)&&uc.tables.every(t=>Object.prototype.hasOwnProperty.call(schema.tables,t)),id+': unknown physical table');
 assert(Array.isArray(uc.tests)&&uc.tests.length,id+': no Test Case IDs');
 const spec=index+id+'/specification.md',diagram=index+id+'/sequence.mmd';
 assert(existsSync(file(spec)),id+': missing specification.md');
 assert(existsSync(file(diagram)),id+': missing sequence.mmd');
 if(!existsSync(file(spec))||!existsSync(file(diagram)))continue;
 const text=txt(spec),source=txt(diagram).trim();
 lintDiagram(source,id);
 for(const line of source.split(/\r?\n/).map(x=>x.trim()).filter(l=>/^(participant|actor) /.test(l)))assert(!RETIRED.test(line),id+': participant of a retired runtime: '+line);
 for(const op of uc.ops||[])assert(source.includes(op),id+': operation not drawn in its sequence diagram '+op);
 for(const job of uc.jobs||[]){assert(source.includes(job),id+': job not drawn in its sequence diagram '+job);assert(txt(spec).includes('`'+job+'`'),id+': job not shown in spec '+job);}
 assert(text.includes(STATUS[uc.status]||'?'),id+': spec/catalog evidence status drift');
 assert(text.includes('## 2. Preconditions')&&text.includes('## 3. Successful outcome')&&text.includes('## 4. Failure')&&text.includes('## 5. Persistence')&&text.includes('## 6. Acceptance')&&text.includes('## 7. Development'),id+': missing mandatory spec section');
 const match=text.match(/## 9\. GitHub Mermaid Preview\s*```mermaid\s*([\s\S]*?)\s*```/);
 assert(Boolean(match),id+': Mermaid rendered preview not embedded');
 if(match)assert(match[1].trim()===source,id+': spec Mermaid preview diverged from canonical .mmd');
 assert(indexDoc.includes(id+'/specification.md'),id+': missing Use Case index entry');
 assert(matrix.includes('use-cases/'+id+'/specification.md'),id+': missing traceability matrix entry');
 for(const op of uc.ops){
  assert(known.has(op),id+': unknown API operation '+op);
  if(!seen.has(op))seen.set(op,[]);
  seen.get(op).push(id);
  assert(text.includes('`'+op+'`'),id+': API operation not shown in spec '+op);
 }
 for(const p of [...uc.source,...uc.testSources]){
  assert((p.startsWith('backend/gas/')||p.startsWith('backend/core/'))&&existsSync(file(app+p)),id+': missing source/test file '+p);
 }
}
for(const op of ops){
 const owners=seen.get(op)||[];
 assert(owners.length===1,op+': must have exactly one owning UC, found '+owners.join(','));
 assert(matrix.includes('`'+op+'`'),op+': missing traceability matrix row');
}
assert(seen.size===ops.length,'Unexpected API mapping count');
assert(!matrix.includes('PENDING_REAL_GAS'),'Traceability matrix retains blanket pre-live status');
assert(txt('blueprint/MASTER_WEB_APP_BLUEPRINT.md').includes('USE_CASE_SEQUENCE_STANDARD.md'),'Web Blueprint must link UML standard');
assert(txt('blueprint/MASTER_GAS_BACKEND_API_BLUEPRINT.md').includes('USE_CASE_SEQUENCE_STANDARD.md'),'GAS Blueprint must link UML standard');
for(const e of fails)console.error('FAIL: '+e);
console.log('Vehicle Use Case SSOT: '+(fails.length?'FAILED':'PASSED')+
  '; '+ids.size+' UC diagrams; '+seen.size+'/'+ops.length+' unique v1 operations; '+fails.length+' errors');
if(fails.length)process.exitCode=1;
