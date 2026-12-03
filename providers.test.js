import test from 'node:test';
import assert from 'node:assert/strict';
import {cbeReceiptRequest,parseCbeReceiptText,receiverMatches,lookup,money,parseReceipt,portalUrl,presets,receiptReference,validId} from './providers.js';

const provider={format:'json',suffix:'1234',success:'success|paid',fields:{
  id:'receipt.ref',amount:'receipt.amount',sender:'receipt.sender',account:'receipt.account',timestamp:'receipt.time',status:'receipt.status',currency:'receipt.currency',canonicalId:'receipt.transaction'
}};
const payload = {ref:'TOKEN+7',amount:'ETB 1,234.05',sender:'Hana Bekele',account:'•••• 1234',time:'2026-11-23 16:00:00',status:'PAID',currency:'ETB',transaction:'FT123'};
const parse = patch => parseReceipt(JSON.stringify({receipt:{...payload,...patch}}),provider,payload.ref);
test('approved URLs encode opaque references and reject unsupported destinations',()=>{
  const url=portalUrl('https://online.bunnabanksc.com/st_backend/api/v1/advice?data={TXN_ID}','e+/Ab=');
  assert.equal(url.searchParams.get('data'),'e+/Ab=');
  assert.throws(()=>portalUrl('https://example.com/{TXN_ID}','A'));
  assert.throws(()=>portalUrl('https://online.bunnabanksc.com/#{TXN_ID}','A'));
  assert.equal(validId('..'),false);
  assert.equal(validId(null),false);
});
test('amounts are exact ETB minor units',()=>{
  assert.equal(money('1,234.05 ETB'),123405);
  for(const value of ['0.00','1.999','-10','1e3','1,23','USD 1.00'])assert.equal(money(value),null);
});
test('receipt links resolve only for their selected provider and configured template',()=>{
  const cbe=presets.find(provider=>provider.id==='cbe');
  const bunna=presets.find(provider=>provider.id==='bunna');
  const telebirr=presets.find(provider=>provider.id==='telebirr');
  assert.equal(receiptReference(' https://mbreciept.cbe.com.et/v2-test_7 ',cbe),'v2-test_7');
  assert.equal(receiptReference(portalUrl(bunna.template,'A+/=').href,bunna),'A+/=');
  assert.equal(receiptReference(portalUrl(telebirr.template,'TEST01').href,telebirr),'TEST01');
  assert.equal(receiptReference('https://mbreciept.cbe.com.et/v2-test_7',telebirr),null);
  assert.equal(receiptReference('https://mbreciept.cbe.com.et/v2-test_7?unexpected=1',cbe),null);
  assert.equal(receiptReference('https://user@mbreciept.cbe.com.et/v2-test_7',cbe),null);
  assert.equal(receiptReference(portalUrl(bunna.template,'TOKEN').href+'&extra=1',bunna),null);
});
test('mapped receipt must match reference, success, account, and supplied currency',async()=>{
  assert.deepEqual(await parse(),{status:'VERIFIED',amount:123405,sender:'Hana Bekele',timestamp:'2026-11-23T13:00:00.000Z',canonical:'FT123'});
  for(const patch of [{ref:'OTHER'},{status:'PENDING'},{account:'•••• 5678'},{currency:'USD'}])assert.equal((await parse(patch)).status,'FAILED');
  assert.equal((await parse({account:'•••• 5678'})).reason,'RECIPIENT_MISMATCH');
  await assert.rejects(parse({time:'unknown'}));
  await assert.rejects(parse({time:'2026-02-30 16:00:00'}));
  await assert.rejects(parse({time:'2026-11-23 24:00:00'}));
  await assert.rejects(parse({ref:''}));
});
test('demo provider has separate verified and missing receipt paths',async()=>{
  assert.equal((await lookup({id:'demo'},'DEMO-1001')).status,'VERIFIED');
  assert.equal((await lookup({id:'demo'},'FAKE')).status,'FAILED');
});
test('receipts cannot verify with an empty merchant suffix or missing required values',async()=>{
  await assert.rejects(parseReceipt(JSON.stringify({receipt:payload}),{...provider,suffix:''},payload.ref));
  for (const patch of [{amount:'0'},{sender:''},{transaction:'..'},{currency:''}]) {
    await assert.rejects(parse(patch));
  }
});
test('HTML receipt mappings apply reference and receiving account checks',async()=>{
  const htmlProvider={format:'html',suffix:'1234',success:'PAID',fields:{
    id:'#ref',amount:'#amount',sender:'#sender',account:'#account',timestamp:'#time',status:'#status'
  }};
  const html='<span id="ref">TX1</span><span id="amount">100.50</span><span id="sender">Test Sender</span><span id="account">****1234</span><span id="time">2026-11-24 14:30:00</span><span id="status">PAID</span>';
  assert.equal((await parseReceipt(html,htmlProvider,'TX1')).amount,10050);
  assert.equal((await parseReceipt(html,htmlProvider,'OTHER')).status,'FAILED');
  assert.equal((await parseReceipt(html,{...htmlProvider,suffix:'5678'},'TX1')).status,'FAILED');
});



test('a visible recipient number takes precedence over the holder name',()=>{
  const destination={accountNumber:'1000123456',holderName:'Abebe'};
  assert.equal(receiverMatches('1000123456','Someone Else',destination),true);
  assert.equal(receiverMatches('999999','ABEBE - Kebede Tesfaye',destination),false);
  assert.equal(receiverMatches('','ABEBE - Kebede Tesfaye',destination),true);
  assert.equal(receiverMatches('****3456','Someone Else',destination),true);
  assert.equal(receiverMatches('****9999','Abebe',destination),false);
  assert.equal(receiverMatches('999999','Abebech',destination),false);
  assert.equal(receiverMatches('3456','Someone Else',destination),false);
  assert.equal(receiverMatches('+251911234567','Abebe',{id:'telebirr',accountNumber:'0911234567'}),true);
  assert.equal(receiverMatches('+251911234568','Abebe',{id:'telebirr',accountNumber:'0911234567',holderName:'Abebe'}),false);
});
test('automatic reader checks provider receipt evidence',async()=>{
  const destination={automatic:true,accountNumber:'1000123456',holderName:'Abebe'};
  const receipt={transactionId:'FT123',amount:'120.00',receiverAccount:'1000123456',
    receiverName:'ABEBE Kebede',status:'Completed',transactionDate:'2026-12-01 12:00:00'};
  assert.equal((await parseReceipt(JSON.stringify(receipt),destination,'FT123')).status,'VERIFIED');
  assert.equal((await parseReceipt(JSON.stringify({...receipt,status:'Pending'}),destination,'FT123')).status,'FAILED');
  assert.equal((await parseReceipt(JSON.stringify({...receipt,receiverAccount:'999999'}),destination,'FT123')).reason,'RECIPIENT_MISMATCH');
});

test('CBE FT routing uses the saved receiving account',()=>{
  const cbe={...presets[0],accountNumber:'1000012345678'};
  const request=cbeReceiptRequest(cbe,'FT26313GYBJ1');
  assert.equal(request.url.origin,'https://apps.cbe.com.et:100');
  assert.equal(request.url.searchParams.get('id'),'FT26313GYBJ112345678');
  assert.equal(request.reference,'FT26313GYBJ1');
  assert.equal(request.format,'pdf');
  assert.equal(cbeReceiptRequest(cbe,'v2-token123').format,'json');
  assert.throws(()=>cbeReceiptRequest({...cbe,accountNumber:'7752'},'FT26313GYBJ1'));
});
test('CBE PDF text requires matching reference, receiver and transferred amount',()=>{
  const provider={accountNumber:'1000012345678',holderName:'MUNIR'};
  const text='Commercial Bank of Ethiopia Customer Receipt\nReference No. FT26313GYBJ1\nPayer YOSEF HASABE\nAccount 1000000011111\nReceiver MUNIR AYUB\nAccount 1000012345678\nTransferred Amount 499.61 ETB\nCommission or Service Charge 0.61 ETB\nPayment Date & Time 11/8/2026, 9:41:00 PM';
  const result=parseCbeReceiptText(text,provider,'FT26313GYBJ1');
  assert.equal(result.status,'VERIFIED');
  assert.equal(result.amount,49961);
  assert.equal(result.timestamp,'2026-11-08T18:41:00.000Z');
  assert.equal(parseCbeReceiptText(text,provider,'FT26313GYBJ2').status,'FAILED');
  assert.equal(parseCbeReceiptText(text,{accountNumber:'9999999999999',holderName:'MUNIR'},'FT26313GYBJ1').reason,'RECIPIENT_MISMATCH');
});
