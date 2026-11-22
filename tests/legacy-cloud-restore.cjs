const assert=require('node:assert/strict'),{gzipSync}=require('node:zlib'),{createHash}=require('node:crypto');
const {fixture,server}=require('./fixtures.cjs');
const optional=['expenses','inventoryLogs','pendingOrders','walletEntries','businessEvents'];
(async()=>{
 for(const compressed of [false,true]){
  const source=fixture();await source.store.checkout(source.input('legacy-order'));
  const legacy=JSON.parse(JSON.stringify(source.store.backupPayload()));
  for(const key of optional)delete legacy[key];
  const original=JSON.stringify(legacy);
  const f=fixture(),S=f.store,srv=server(f,legacy);
  if(compressed){
   const bytes=Buffer.from(original);
   srv.legacy.fields.content.stringValue=JSON.stringify({format:'salon-pos-gzip-v1',rawBytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),data:gzipSync(bytes).toString('base64')});
  }
  const cloudBefore=JSON.stringify(srv.legacy),localBefore=JSON.stringify(S.all());
  const download=await S.cloudDownload(S.all().settings);
  for(const key of optional)assert.ok(Array.isArray(download[key]),key+' normalized');
  assert.equal(JSON.stringify(S.all()),localBefore,'download only must not touch local data');
  await S.restore(download);
  assert.equal(S.all().transactions[0].id,'legacy-order');
  assert.equal(S.all().customers[0].totalSpend,legacy.customers[0].totalSpend);
  assert.equal(S.all().settings.autoSync,false,'restore cannot silently enable auto upload');
  assert.ok(f.data.get(S.PREFIX+'before-restore'),'pre-restore recovery copy retained');
  assert.doesNotThrow(()=>S.monthlyBusiness('2026-10'));
  await S.cloudBackup(S.all().settings,true);
  const restored=await S.cloudDownload(S.all().settings);
  assert.equal(restored.transactions[0].id,'legacy-order');
  assert.equal(JSON.stringify(srv.legacy),cloudBefore,'original cloud never overwritten');
  assert.equal(JSON.stringify(legacy),original,'original object never mutated');
  console.log('PASS missing legacy collections: '+(compressed?'compressed':'plain')+' cloud download, restore, report and create-only backup');
 }
 const f=fixture(),S=f.store,legacy=S.backupPayload();delete legacy.businessEvents;
 for(const invalid of [null,{},'bad']){
  const before=JSON.stringify(S.all());
  await assert.rejects(async()=>S.restore({...legacy,businessEvents:invalid}),/格式/);
  assert.equal(JSON.stringify(S.all()),before,'malformed events rejected without writes');
 }
 console.log('PASS invalid ledger types remain rejected');
 const protectedDevice=fixture(),P=protectedDevice.store,old=P.backupPayload();
 delete old.businessEvents;
 await P.checkout(protectedDevice.input('protected-order'));
 const draft=P.salaryDraft('s1','2026-10');
 await P.saveSalary({staffId:'s1',month:'2026-10',expected:JSON.stringify(draft)});
 const protectedBefore=JSON.stringify(P.all());
 await assert.rejects(()=>P.restore(old),/營運帳本/);
 assert.equal(JSON.stringify(P.all()),protectedBefore,'legacy backup cannot erase existing ledger');
 console.log('PASS legacy compatibility never bypasses existing ledger protection');
})().catch(e=>{console.error(e);process.exitCode=1});
