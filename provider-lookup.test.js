import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import dns from 'node:dns/promises';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {presets,receivingDestination,receiptReference,receiptRequest,lookup,fetchReceipt} from './providers.js';

function lookupInput(provider) {
  if(provider.template)return provider.id==='cbe' ? 'v2-TestReceipt' : 'TX1';
  const tenant = {'kaafi-ebirr':'kaafi','coopay-ebirr':'coopay',ebirr:'wallet'}[provider.id] || 'receipt';
  return provider.origin+'/'+tenant+'/TX1';
}

test('every provider keeps missing receipts unverified and distinguishes bank connection errors',async()=>{
  for(const preset of presets){
    const provider=receivingDestination({id:preset.id,accountNumber:'1000012345678',holderName:'Abebe'});
    const input=lookupInput(provider);
    assert.ok(receiptReference(input,provider),preset.id);
    const missing=await lookup(provider,input,async()=>null);
    assert.equal(missing.status,'UNVERIFIED',preset.id);
    assert.equal(missing.reason,'RECEIPT_NOT_FOUND',preset.id);
    for(const [statusCode,reason] of [[403,'BANK_ACCESS_BLOCKED'],[429,'BANK_RATE_LIMITED'],[503,'BANK_UNREACHABLE']]){
      const result=await lookup(provider,input,async()=>{throw Object.assign(Error('bank response'),{statusCode});});
      assert.equal(result.status,'UNAVAILABLE',preset.id);
      assert.equal(result.reason,reason,preset.id);
    }
  }
});

test('saving receiving details preserves existing provider templates and mappings',()=>{
  for(const preset of presets){
    const existing={...preset,template:preset.origin+'/custom/{TXN_ID}',fields:{id:'receipt.reference'},enabled:false};
    const result=receivingDestination({id:preset.id,accountNumber:'1000012345678',holderName:'Abebe'},existing);
    assert.equal(result.template,existing.template);
    assert.deepEqual(result.fields,existing.fields);
    assert.equal(result.automatic,false);
    assert.equal(result.enabled,true);
  }
  assert.throws(()=>receivingDestination({id:'cbe',accountNumber:'7752',holderName:'Abebe'}),/full CBE/);
});

test('transaction-specific links use their actual approved provider path',()=>{
  for(const provider of presets.filter(item=>!item.template)){
    const input=lookupInput(provider);
    assert.equal(receiptReference(input,provider),input);
    const request=receiptRequest(provider,input);
    assert.equal(request.url.href,input);
    assert.equal(request.reference,'TX1');
    assert.equal(receiptReference('https://example.com/receipt/TX1',provider),null);
    assert.equal(receiptReference(provider.origin+'/',provider),null);
  }
  const kaafi=presets.find(item=>item.id==='kaafi-ebirr');
  assert.equal(receiptReference('https://receipt.ebirr.com/coopay/TX1',kaafi),null);
});

test('CBE tries the branch receipt path after the mobile PDF path returns no receipt',async()=>{
  const provider=receivingDestination({id:'cbe',accountNumber:'1000012345678',holderName:'Abebe'});
  const urls=[];
  const result=await lookup(provider,'FT26336C61RV',async url=>{urls.push(url.href);return null;});
  assert.equal(result.status,'UNVERIFIED');
  assert.equal(urls.length,2);
  assert.ok(urls[0].includes('?id=FT26336C61RV12345678'));
  assert.ok(urls[1].endsWith('/BranchReceipt/FT26336C61RV&12345678'));
  const branch='https://apps.cbe.com.et:100/BranchReceipt/FT26336C61RV&12345678';
  assert.equal(receiptReference(branch,provider),branch);
  assert.equal(receiptRequest(provider,branch).reference,'FT26336C61RV');
});

test('missing receipt input never makes an outbound request',async()=>{
  for(const provider of presets.filter(item=>!item.template)){
    const result=await lookup(provider,'TX1',async()=>assert.fail('unexpected network request'));
    assert.equal(result.status,'UNVERIFIED');
    assert.equal(result.reason,'RECEIPT_INPUT_REQUIRED');
  }
});

test('unreadable bank pages stay unavailable instead of failing a payment',async()=>{
  for(const preset of presets){
    const provider=receivingDestination({id:preset.id,accountNumber:'1000012345678',holderName:'Abebe'});
    const result=await lookup(provider,lookupInput(provider),async()=>Buffer.from('<html><h1>Sign in</h1></html>'));
    assert.equal(result.status,'UNAVAILABLE',preset.id);
  }
});

test('shared JSON and Telebirr HTML readers accept complete synthetic bank responses',async()=>{
  for(const preset of presets){
    const provider=receivingDestination({id:preset.id,accountNumber:'1000012345678',holderName:'Abebe'});
    const input=lookupInput(provider);
    const reference=receiptRequest(provider,input).reference;
    const json={transactionId:reference,amount:'120.00',receiverAccountNumber:'1000012345678',
      receiverName:'Abebe Kebede',senderName:'Test Sender',transactionDate:'2026-12-01 12:00:00',status:'Completed',currency:'ETB'};
    const html='<table><tr><th>Invoice No</th><th>Settled Amount</th><th>Payment date</th></tr>'+
      '<tr><td>TX1</td><td>120.00 Birr</td><td>01-12-2026 12:00:00</td></tr>'+
      '<tr><td>Credited party account no</td><td>1000012345678</td></tr>'+
      '<tr><td>Payer Name</td><td>Test Sender</td></tr>'+
      '<tr><td>Transaction status</td><td>Completed</td></tr></table>';
    const result=await lookup(provider,input,async()=>Buffer.from(preset.id==='telebirr' ? html : JSON.stringify(json)));
    assert.equal(result.status,'VERIFIED',preset.id+': '+result.message);
    assert.equal(result.amount,12000);
  }
});

test('receipt downloads follow safe redirects and reject private or unrelated destinations',async t=>{
  const calls=[];
  t.mock.method(dns,'lookup',async()=>[{address:'8.8.8.8',family:4}]);
  t.mock.method(https,'get',(url,options,callback)=>{
    calls.push(url.href);
    const request=new EventEmitter();
    request.destroy=error=>request.emit('error',error);
    queueMicrotask(()=>{
      const response=Readable.from([Buffer.from('receipt')]);
      response.statusCode=url.pathname==='/start' ? 302 : 200;
      response.headers=url.pathname==='/start' ? {location:'/receipt/TX1'} : {};
      callback(response);
    });
    return request;
  });
  assert.equal((await fetchReceipt(new URL('https://transactioninfo.ethiotelecom.et/start'))).toString(),'receipt');
  assert.equal(calls.length,2);
  await assert.rejects(fetchReceipt(new URL('https://example.com/receipt/TX1')),/Unapproved/);
  t.mock.method(dns,'lookup',async()=>[{address:'127.0.0.1',family:4}]);
  await assert.rejects(fetchReceipt(new URL('https://transactioninfo.ethiotelecom.et/receipt/TX1')),/unavailable/);
});

function receiptPdf(lines) {
  const escaped=lines.map(line=>line.replace(/[()\\]/g,'\\$&'));
  const content='BT /F1 10 Tf 40 780 Td 14 TL '+escaped.map(line=>'('+line+') Tj T*').join(' ')+' ET';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 900] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+Buffer.byteLength(content)+' >>\nstream\n'+content+'\nendstream'
  ];
  let document='%PDF-1.4\n';
  const offsets=[0];
  objects.forEach((object,index)=>{
    offsets.push(Buffer.byteLength(document));
    document+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
  });
  const xref=Buffer.byteLength(document);
  document+='xref\n0 6\n0000000000 65535 f \n';
  document+=offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
  document+='trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
  return Buffer.from(document);
}

test('downloaded CBE and labeled provider PDFs pass through actual PDF text extraction',async()=>{
  const cbe=receivingDestination({id:'cbe',accountNumber:'1000012345678',holderName:'Abebe'});
  const cbePdf=receiptPdf([
    'Commercial Bank of Ethiopia Customer Receipt','Reference No. FT26336C61RV',
    'Payer Test Sender','Account 1000000000000','Receiver Abebe Kebede','Account 1000012345678',
    'Transferred Amount 120.00 ETB','Payment Date & Time 12/1/2026, 12:00:00 PM'
  ]);
  const result=await lookup(cbe,'FT26336C61RV',async()=>cbePdf);
  assert.equal(result.status,'VERIFIED',result.message);
  assert.equal(result.amount,12000);
  const ahadu=receivingDestination({id:'ahadu',accountNumber:'1000012345678',holderName:'Abebe'});
  const pdf=receiptPdf([
    'Transaction ID: TX1','Amount: 120.00','Receiver Account: 1000012345678',
    'Receiver Name: Abebe Kebede','Sender Name: Test Sender','Status: Completed',
    'Transaction Date: 2026-12-01 12:00:00','Currency: ETB'
  ]);
  const generic=await lookup(ahadu,lookupInput(ahadu),async()=>pdf);
  assert.equal(generic.status,'VERIFIED',generic.message);
  assert.equal(generic.amount,12000);
});
