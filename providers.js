import https from 'node:https';
import dns from 'node:dns/promises';

export const presets = [
  ['cbe','Commercial Bank of Ethiopia','https://mb.cbe.com.et/api/v1/transactions/public/transaction-detail/{TXN_ID}','json'],
  ['boa','Bank of Abyssinia','https://cs.bankofabyssinia.com/api/onlineSlip/getDetails/?id={TXN_ID}','json'],
  ['dashen','Dashen Bank','https://receipts.dashenbanksc.com/receipt/{TXN_ID}','html'],
  ['siinqee','Siinqee Bank','https://receipts.siinqeebank.com:871/generate/{TXN_ID}','html'],
  ['bunna','Bunna International Bank','https://online.bunnabanksc.com/st_backend/api/v1/advice?data={TXN_ID}','json'],
  ['zamzam','ZamZam Bank','https://receipt-backend.zamzambank.com.et/api/v1/invoice/{TXN_ID}','json'],
  ['ahadu','Ahadu Bank','','pdf','https://receipt.ahadubank.com'],
  ['berhan','Berhan Bank','','pdf','https://transactioninfo.berhanonline.et'],
  ['telebirr','Telebirr','https://transactioninfo.ethiotelecom.et/receipt/{TXN_ID}','html'],
  ['mpesa','M-Pesa Ethiopia','https://m-pesabusiness.safaricom.et/api/receipt/getReceipt?trxNo={TXN_ID}','json'],
  ['ebirr','eBirr','','html','https://receipt.ebirr.com'],
  ['kaafi-ebirr','Kaafi eBirr','','html','https://receipt.ebirr.com'],
  ['coopay-ebirr','Coopay eBirr','','html','https://receipt.ebirr.com'],
].map(([id,name,template,format,origin]) => ({ id,name,template,format,origin: origin || new URL(template).origin, suffix:'', fields:{}, success:'', enabled:false }));
export const fieldNames = ['id','amount','sender','account','timestamp','status','currency','canonicalId'];
export function receivingDestination(input,existing) {
  const preset = presets.find(item=>item.id===input.id);
  const accountNumber = String(input.accountNumber || '').replace(/[\s-]/g,'');
  const holderName = String(input.holderName || '').trim();
  if (!preset || !/^\d{4,30}$/.test(accountNumber) || !holderName || holderName.length>180 || holderName.includes('\0')) throw Error('Choose a provider and enter its receiving account number and holder name.');
  if (preset.id==='cbe' && accountNumber.length<8) throw Error('Enter the full CBE receiving account number. Four visible digits cannot be used to look up an FT receipt.');
  const base = {...preset,...existing};
  const hasMappings = Object.values(base.fields || {}).some(value=>typeof value==='string' && value.trim());
  return {...base,accountNumber,holderName,suffix:accountNumber,enabled:true,automatic:base.automatic ?? !hasMappings};
}
const telebirr = presets.find(provider => provider.id === 'telebirr');
telebirr.success = 'Completed';
telebirr.fields = {
  id: 'column:Invoice No', amount: 'column:Settled Amount', timestamp: 'column:Payment date',
  account: 'label:Credited party account no', sender: 'label:Payer Name', status: 'label:Transaction status'
};

function telebirrValue(document, field) {
  const [kind, label] = field.split(':');
  const values = [];
  document('tr').each((_, row) => {
    const cells = document(row).children('td,th');
    cells.each((index, cell) => {
      const heading = document(cell).text().split('/').pop().trim().replace(/\s+/g,' ').replace(/[.:]+$/,'').toLowerCase();
      if (heading !== label.toLowerCase()) return;
      const next = document(row).next('tr');
      const dataRow = next.length ? next : document(row).parent('thead').next('tbody').children('tr').first();
      const value = kind === 'label' ? cells.eq(index+1) : dataRow.children('td,th').eq(index);
      values.push(value.text().trim());
    });
  });
  return values.length === 1 ? values[0] : '';
}
export const approvedOrigins = new Set([...presets.map(p=>p.origin), 'https://apps.cbe.com.et:100', 'https://mbreciept.cbe.com.et', ...(process.env.PORTAL_ORIGINS || '').split(',').map(x=>x.trim()).filter(Boolean)]);
export const normalize = value => String(value).trim().toUpperCase();
export const validId = value => typeof value === 'string' && /^[A-Za-z0-9._~+\/=\-]{1,200}$/.test(value) && !/^\.{1,2}$/.test(value);
export function portalUrl(template, id) {
  if (!validId(id) || template.split('{TXN_ID}').length !== 2) throw Error('Enter one {TXN_ID} placeholder and a valid reference.');
  const start = template.indexOf('{TXN_ID}');
  const authority = template.match(/^https:\/\/[^/?#]+/i)?.[0];
  const url = new URL(template.replace('{TXN_ID}', encodeURIComponent(id)));
  if (!authority || start < authority.length || url.hash || url.username || url.password || !approvedOrigins.has(url.origin)) {
    throw Error('Use an approved HTTPS origin and put the reference in the path or query.');
  }
  return url;
}
export function receiptReference(value, provider) {
  const input = typeof value==='string' ? value.trim() : '';
  if (validId(input)) return input;
  if (!input.startsWith('https://') || input.length>2048) return null;
  try {
    const url = new URL(input);
    if (provider.id==='cbe' && url.origin==='https://apps.cbe.com.et:100' && url.pathname==='/' && !url.username && !url.password && !url.hash && [...url.searchParams.keys()].length===1 && url.searchParams.has('id')) {
      const token = url.searchParams.get('id');
      return /^FT[A-Z0-9]{9,10}\d{8}$/i.test(token || '') ? token.toUpperCase() : null;
    }
    if (!url.username && !url.password && !url.hash && provider.id==='cbe' && url.origin==='https://apps.cbe.com.et:100' && !url.search && /^\/BranchReceipt\/FT[A-Z0-9]{9,10}&\d{8}$/i.test(url.pathname)) return url.href;
    if (!provider.template) {
      const origin = provider.origin || presets.find(item=>item.id===provider.id)?.origin;
      if (url.origin!==origin || url.username || url.password || url.hash || url.pathname==='/') return null;
      const tenant = url.pathname.split('/').filter(Boolean)[0]?.toLowerCase();
      if (provider.id==='kaafi-ebirr' && tenant!=='kaafi') return null;
      if (provider.id==='coopay-ebirr' && !['coopay','coop'].includes(tenant)) return null;
      if (provider.id==='ebirr' && ['kaafi','coopay','coop'].includes(tenant)) return null;
      return approvedOrigins.has(url.origin) ? url.href : null;
    }
    const marker = 'ETHIO_REFERENCE_PLACEHOLDER';
    const [prefix,suffix] = portalUrl(provider.template,marker).href.split(marker);
    if (suffix!==undefined && url.href.startsWith(prefix) && url.href.endsWith(suffix)) {
      const ref = decodeURIComponent(url.href.slice(prefix.length,url.href.length-suffix.length));
      if (validId(ref) && portalUrl(provider.template,ref).href===url.href) return ref;
    }
    const cbeShort = provider.id==='cbe' && provider.template===presets[0].template &&
      url.origin==='https://mbreciept.cbe.com.et' && !url.username && !url.password && !url.search && !url.hash &&
      /^\/[A-Za-z0-9_-]+$/.test(url.pathname);
    return cbeShort && validId(url.pathname.slice(1)) ? url.pathname.slice(1) : null;
  } catch {
    return null;
  }
}
export function money(value) {
  const input = String(value).trim().replace(/^ETB\s+|\s+ETB$/ig,'');
  if (!/^(?:\d{1,10}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{1,2})?$/.test(input)) return null;
  const [whole, fraction = ''] = input.replaceAll(',','').split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2,'0'));
  return cents > 0 && cents < 1e12 ? cents : null;
}
function receiptTime(value) {
  const time = value?.trim();
  if (!time || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(time)) return null;
  const day = time.slice(0,10);
  const midnight = new Date(day+'T00:00:00Z');
  if (Number.isNaN(midnight.valueOf()) || midnight.toISOString().slice(0,10)!==day || time.slice(11,13)==='24') return null;
  const date = new Date(time.replace(' ','T') + (/(Z|[+-]\d{2}:?\d{2})$/.test(time) ? '' : '+03:00'));
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}
async function pdfText(body) {
  const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({data:new Uint8Array(body),isEvalSupported:false,disableFontFace:true,useSystemFonts:false});
  try {
    const document = await task.promise;
    if (document.numPages > 5) throw Error('Receipt has too many pages');
    const lines = [];
    for (let index=1;index<=document.numPages;index++) {
      const page = await document.getPage(index);
      const {items} = await page.getTextContent();
      let line = '';
      for (const item of items) {
        if ('str' in item) line += item.str + ' ';
        if (item.hasEOL) { lines.push(line.trim()); line = ''; }
      }
      if (line.trim()) lines.push(line.trim());
    }
    return lines;
  } finally {
    await task.destroy();
  }
}
export function cbeReceiptRequest(provider, id) {
  if (id.startsWith('https://')) {
    if (receiptReference(id,provider)!==id) throw Error('Use a CBE receipt link.');
    const url = new URL(id);
    const match = url.pathname.match(/^\/BranchReceipt\/(FT[A-Z0-9]{9,10})&(\d{8})$/i);
    if(!match)throw Error('Unsupported CBE receipt link.');
    return {url,reference:match[1].toUpperCase(),format:'pdf'};
  }
  const legacy = id.match(/^(FT[A-Z0-9]{9,10})(?:-?(\d{8}))?$/i);
  if (!legacy) return {url:portalUrl(provider.template,id),reference:id,format:'json'};
  const suffix = legacy[2] || String(provider.accountNumber || provider.suffix || '').replace(/\D/g,'').slice(-8);
  if (suffix.length!==8) throw Error('Save the full CBE receiving account number so the system can look up FT references automatically.');
  return {
    url:portalUrl('https://apps.cbe.com.et:100/?id={TXN_ID}',legacy[1].toUpperCase()+suffix),
    alternatives:[new URL('https://apps.cbe.com.et:100/BranchReceipt/'+legacy[1].toUpperCase()+'&'+suffix)],
    reference:legacy[1].toUpperCase(),format:'pdf'
  };
}
function recipientMismatch() {
  return {status:'FAILED',reason:'RECIPIENT_MISMATCH',message:'The receipt’s receiving account or phone number does not match your saved destination. This payment was not verified.'};
}
export function parseCbeReceiptText(text, provider, id) {
  if (!/Commercial Bank of Ethiopia/i.test(text) || !/Customer Receipt/i.test(text)) throw Error('The bank response is not a CBE customer receipt.');
  const reference = text.match(/Reference\s*(?:No\.?|Number)[^\n]*?\b(FT[A-Z0-9]{9,10})\b/i)?.[1];
  if (!reference)throw Error('The CBE receipt reference could not be read.');
  if (normalize(reference)!==normalize(id)) return {status:'FAILED',message:'The bank receipt reference does not match this transaction.'};
  const receiver = text.match(/\bReceiver\s*:?\s*([^\n]+)\s*\n\s*Account\s*:?\s*([\d*Xx -]+)/i);
  if (!receiver)throw Error('The CBE receipt receiver could not be read.');
  if (!receiverMatches(receiver[2],receiver[1],provider)) return recipientMismatch();
  const amount = money(text.match(/Transferred\s+Amount\s*:?\s*([\d,.]+)\s*ETB/i)?.[1]);
  const date = text.match(/Payment\s+Date\s*&\s*Time\s*:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!amount || !date) throw Error('The bank receipt amount or payment date could not be read.');
  const hour = Number(date[4])%12 + (date[7].toUpperCase()==='PM' ? 12 : 0);
  if(Number(date[4])<1 || Number(date[4])>12)throw Error('Invalid receipt time.');
  const timestamp = receiptTime(date[3]+'-'+date[1].padStart(2,'0')+'-'+date[2].padStart(2,'0')+'T'+String(hour).padStart(2,'0')+':'+date[5]+':'+(date[6] || '00'));
  if(!timestamp)throw Error('Invalid receipt date.');
  const sender = text.match(/\bPayer\s*:?\s*([^\n]+)/i)?.[1]?.trim() || '';
  return {status:'VERIFIED',amount,timestamp,sender:sender.slice(0,180),canonical:reference.toUpperCase()};
}
export function receiverMatches(account, name, provider) {
  const digits = value => String(value || '').replace(/[^0-9]/g,'');
  const words = value => String(value || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const wallet = ['telebirr','mpesa','ebirr','kaafi-ebirr','coopay-ebirr'].includes(provider.id);
  const phone = value => value.replace(/^(?:251|0)([79]\d{8})$/,'$1');
  const expected = digits(provider.accountNumber || provider.suffix);
  const actual = digits(account);
  if (actual.length>=4) {
    if (expected.length<4) return false;
    if (!provider.accountNumber) return actual.endsWith(expected);
    const masked = String(account).replace(/[\s-]/g,'').match(/^(\d*)[*Xx•]+(\d{4,})$/);
    if (masked) return expected.startsWith(masked[1]) && expected.endsWith(masked[2]);
    return wallet ? phone(actual)===phone(expected) : actual===expected;
  }
  const expectedWords = words(provider.holderName);
  const nameMatch = expectedWords.some(word=>words(name).includes(word));
  return !actual && nameMatch;
}
async function automaticReceipt(body, provider, id) {
  const aliases = {
    id:['transactionid','transactionreference','reference','referenceno','referencenumber','invoiceno','invoicenumber','receiptid','transactionno','ftnumber'],
    amount:['amount','settledamount','transferredamount','transactionamount','paidamount','transferamount'],
    account:['receiveraccount','receiveraccountnumber','beneficiaryaccount','beneficiaryaccountnumber','creditaccount','creditedpartyaccountno','payeeaccount','toaccount','receiveraccountno','beneficiaryaccountno','creditaccountnumber','recipientaccount'],
    receiver:['receivername','beneficiaryname','payeename','creditedpartyname','accountname','recipientname','receiver','beneficiary'],
    sender:['sendername','payername','remittername','debitaccountname','sender','payer'],
    timestamp:['transactiondate','paymentdate','timestamp','date','valuedate','transactiondatetime','paymentdatetime'],
    status:['transactionstatus','paymentstatus','status'],
    currency:['currency','currencycode']
  };
  const normalizeKey = value => String(value).toLowerCase().replace(/[^a-z0-9]/g,'');
  const values={};
  function collect(key,value){
    if (!['string','number'].includes(typeof value)) return;
    for(const [field,names] of Object.entries(aliases)){
      if(names.includes(normalizeKey(key))){
        (values[field] ||= new Set()).add(String(value).trim());
      }
    }
  }
  let json;
  try{json=JSON.parse(body.toString());}catch{}
  if(Buffer.isBuffer(body) && body.subarray(0,5).toString()==='%PDF-') {
    const lines = await pdfText(body);
    for (const [index,line] of lines.entries()) {
      const pair = line.match(/^([^:]+):\s*(.+)$/);
      if(pair)collect(pair[1],pair[2]);
      else if(index+1<lines.length)collect(line,lines[index+1]);
    }
  }else if(json){
    function visit(value){
      if(!value || typeof value!=='object')return;
      for(const [key,item] of Object.entries(value)){
        collect(key,item);
        if(item && typeof item==='object')visit(item);
      }
    }
    visit(json);
  }else{
    const document=(await import('cheerio')).load(body.toString());
    document('tr').each((_,row)=>{
      const cells=document(row).children('td,th');
      cells.each((index,cell)=>{
        const label=document(cell).text().trim();
        if (document(cell).is('th') || document(row).parent('thead').length) {
          const below=document(row).next('tr').children('td,th').eq(index).text().trim() || document(row).parent('thead').next('tbody').children('tr').first().children('td,th').eq(index).text().trim();
          if(below)collect(label,below);
        }else if (cells.length===2 && index===0) {
          collect(label,cells.eq(1).text().trim());
        }
      });
    });
    document('dt').each((_,element)=>collect(document(element).text(),document(element).next('dd').text()));
  }
  const get = field => values[field]?.size===1 ? [...values[field]][0] : '';
  const reference=get('id');
  if(!reference)throw Error('The receipt reference could not be read unambiguously.');
  if(normalize(reference)!==normalize(id))return {status:'FAILED',message:'The provider receipt reference does not match.'};
  const status=get('status');
  if(!status)throw Error('The payment status could not be read.');
  if(!/^(completed|successful|success|paid|settled)$/i.test(status))return {status:'FAILED',message:'The provider has not confirmed a successful payment.'};
  if(!get('account') && !get('receiver'))throw Error('The receipt receiver could not be read.');
  if(!receiverMatches(get('account'),get('receiver'),provider))return recipientMismatch();
  const currency=get('currency');
  if(currency && normalize(currency)!=='ETB')return {status:'FAILED',message:'The receipt currency is not ETB.'};
  const amount=money(get('amount').replace(/\s*Birr$/i,'').trim());
  const timestamp=receiptTime(get('timestamp').replace(/^(\d{2})[-/](\d{2})[-/](\d{4}) /,'$3-$2-$1 '));
  if(!amount || !timestamp)throw Error('The amount or payment date could not be read reliably.');
  return {status:'VERIFIED',amount,timestamp,sender:get('sender').slice(0,180),canonical:reference};
}
export async function parseReceipt(body, provider, id) {
  if(provider.automatic) {
    if(provider.id==='telebirr'){
      provider={...provider,automatic:false};
    }else return automaticReceipt(body,provider,id);
  }
  if (!/^\d{4,20}$/.test(provider.suffix || '') || !provider.success?.trim() || !provider.fields) {
    throw Error('Complete the receiving account and receipt field settings.');
  }
  const document = provider.format === 'pdf' ? await pdfText(body)
    : provider.format === 'json' ? JSON.parse(body.toString()) : (await import('cheerio')).load(body.toString());
  const get = key => {
    if (key==='receiver' && provider.id==='telebirr' && provider.format==='html') return telebirrValue(document,'label:Credited party name');
    const field = provider.fields[key];
    if (!field) return '';
    if (provider.id === 'telebirr' && provider.format === 'html' && /^(label|column):/.test(field)) {
      return telebirrValue(document, field);
    }
    const value = provider.format === 'json'
      ? field.split('.').reduce((obj,k)=>obj && Object.hasOwn(obj,k) ? obj[k] : undefined, document)
      : provider.format === 'pdf'
        ? document.find(line=>line.startsWith(field))?.slice(field.length).trim()
        : document(field).first().text();
    return ['string','number','boolean'].includes(typeof value) ? String(value).trim() : '';
  };
  const account = get('account');
  const isTelebirr = provider.id === 'telebirr';
  const amount = money(isTelebirr ? get('amount').replace(/\s+Birr$/i,'') : get('amount'));
  const time = get('timestamp');
  const timestamp = receiptTime(isTelebirr ? time.replace(/^(\d{2})-(\d{2})-(\d{4}) /,'$3-$2-$1 ') : time);
  const sender = get('sender');
  const canonical = provider.fields.canonicalId ? get('canonicalId') : get('id');
  const currency = get('currency');
  if (provider.fields.currency && !currency) throw Error('Receipt currency could not be read');
  if (!get('id') || !get('status')) throw Error('Receipt fields could not be read');
  if (get('id') !== id) return {status:'FAILED',message:'The provider receipt reference does not match.'};
  if (!provider.success.split('|').some(s=>normalize(s)===normalize(get('status')))) return {status:'FAILED',message:'The provider has not confirmed a successful payment.'};
  if (!receiverMatches(account,get('receiver'),provider)) return recipientMismatch();
  if (currency && normalize(currency) !== 'ETB') return {status:'FAILED',message:'The receipt currency is not ETB.'};
  if (!validId(canonical) || !amount || !timestamp || !sender) throw Error('Required receipt details could not be read');
  return { status:'VERIFIED', amount, timestamp, sender:sender.slice(0,180), canonical };
}
export function receiptRequest(provider,id) {
  if (provider.id==='cbe') return cbeReceiptRequest(provider,id);
  if (id.startsWith('https://')) {
    if (receiptReference(id,provider)!==id) throw Error('Use the receipt link issued by this provider.');
    const url = new URL(id);
    const reference = url.searchParams.get('id') || url.searchParams.get('reference') ||
      url.searchParams.get('trxNo') || decodeURIComponent(url.pathname.split('/').filter(Boolean).pop());
    if(!validId(reference))throw Error('The receipt link has no supported transaction identifier.');
    return {url,reference,format:provider.format};
  }
  if (!provider.template) throw Error('This provider needs the complete receipt link from the payment confirmation. Upload a receipt showing that link or paste the link.');
  return {url:portalUrl(provider.template,id),reference:id,format:provider.format};
}
export async function fetchReceipt(url, redirects=0, signal=AbortSignal.timeout(12000)) {
  if (url.protocol!=='https:' || url.username || url.password || url.hash || !approvedOrigins.has(url.origin)) throw Error('Unapproved receipt destination.');
  const {default:ipaddr} = await import('ipaddr.js');
  const addresses = await Promise.race([
    dns.lookup(url.hostname,{all:true}),
    new Promise((_, reject)=>{
      if(signal.aborted)reject(signal.reason);
      else signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    })
  ]);
  if (!addresses.length || addresses.some(({address})=>ipaddr.process(address).range()!=='unicast')) throw Error('Portal address is unavailable');
  return new Promise((resolve,reject)=>{
    const req = https.get(url, {
      signal, agent:false,
      headers:{Accept:'application/json, application/pdf, text/html;q=0.9','Accept-Encoding':'identity'},
      lookup: (_host, options, callback) => options.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family)
    }, res=>{
      if ([301,302,303,307,308].includes(res.statusCode)) {
        res.resume();
        if(redirects>=3 || !res.headers.location){reject(Error('Receipt redirect could not be resolved.'));return;}
        let next;
        try { next = new URL(res.headers.location,url); }
        catch {reject(Error('Invalid receipt redirect.'));return;}
        // Keep a receipt redirect within the same bank or approved CBE backend.
        const cbeOrigins = ['https://mbreciept.cbe.com.et','https://mb.cbe.com.et','https://apps.cbe.com.et:100'];
        if(next.origin!==url.origin && !(cbeOrigins.includes(url.origin) && cbeOrigins.includes(next.origin))){
          reject(Error('The bank redirected to an unsupported receipt host.'));return;
        }
        resolve(fetchReceipt(next,redirects+1,signal));return;
      }
      if ([404,410].includes(res.statusCode)) { res.resume(); resolve(null); return; }
      if (res.statusCode !== 200) {
        res.resume();
        const error = new Error('The bank returned HTTP '+res.statusCode+'.');
        error.statusCode = res.statusCode;
        reject(error);return;
      }
      const chunks = [];
      let bytes = 0;
      res.on('data', chunk=>{
        bytes += chunk.length;
        if (bytes > 1_000_000) req.destroy(Error('Receipt is too large'));
        else chunks.push(chunk);
      });
      res.on('error',reject);
      res.on('aborted',()=>reject(Error('The receipt download was interrupted.')));
      res.on('end',()=>resolve(Buffer.concat(chunks)));
    });
    req.on('error',reject);
  });
}
export async function lookup(provider,id,fetcher=fetchReceipt) {
  if (provider.id === 'demo') {
    if (!['DEMO-1001','DEMO-1002','DEMO-1003'].includes(id)) return {status:'FAILED',message:'Reference was not found on the demo portal.'};
    const sample = { 'DEMO-1001':[125000,'Hana Bekele'], 'DEMO-1002':[86050,'Abel Tesfaye'], 'DEMO-1003':[34000,'Sara Alemu'] }[id];
    return {status:'VERIFIED',amount:sample[0],sender:sample[1],timestamp:new Date().toISOString(),canonical:id};
  }
  let request;
  try {
    request = receiptRequest(provider,id);
  } catch(error) {
    return {status:'UNVERIFIED',reason:'RECEIPT_INPUT_REQUIRED',message:error.message};
  }
  let body;
  try {
    body = await fetcher(request.url);
    for (const alternative of request.alternatives || []) {
      if(body!==null)break;
      body = await fetcher(alternative);
    }
  } catch(error) {
    const limited = error.statusCode===429;
    const blocked = [401,403].includes(error.statusCode);
    return {status:'UNAVAILABLE',reason:limited ? 'BANK_RATE_LIMITED' : blocked ? 'BANK_ACCESS_BLOCKED' : 'BANK_UNREACHABLE',
      message:limited ? 'The bank is limiting receipt requests. Wait a moment and retry.' :
        blocked ? 'The bank receipt service blocked this connection. Verification could not be completed.' :
        'The bank receipt service could not be reached or returned an unsupported response. Retry when the connection is available.'};
  }
  if (body === null) return {status:'UNVERIFIED',reason:'RECEIPT_NOT_FOUND',message:provider.id==='cbe' && request.format==='pdf'
    ? 'CBE returned no receipt for this FT reference and receiving account. Confirm the saved account is the receiver, or use the complete receipt link from CBE Mobile.'
    : 'The provider returned no receipt for this lookup. Check the transaction identifier or use the complete receipt link. The payment is unverified.'};
  try {
    if(provider.id==='cbe' && request.format==='pdf') return parseCbeReceiptText((await pdfText(body)).join('\n'),provider,request.reference);
    return await parseReceipt(body,{...provider,format:request.format},request.reference);
  } catch {
    return {status:'UNAVAILABLE',message:'The bank responded, but the receipt fields could not be read. This provider response needs a supported receipt reader. Try the complete receipt link or contact support.'};
  }
}


