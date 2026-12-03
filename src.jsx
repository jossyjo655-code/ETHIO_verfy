import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Activity,ArrowDownLeft,ArrowUpRight,BarChart3,Camera,Check,ChevronRight,CircleAlert,Clock3,FileSearch,ImageUp,LayoutDashboard,LogOut,Menu,Search,Settings,ShieldCheck,UserRound,Users,Wallet,X} from 'lucide-react';
import {Bar,BarChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import './style.css';
import brandLogo from './assets/ethio-verify-logo.png';

const empty = {id:'',name:'',template:'',format:'json',suffix:'',fields:{},success:'',enabled:false};
const fields = {id:'Receipt reference',amount:'Amount',sender:'Sender name',account:'Destination account',timestamp:'Transaction time',status:'Payment status',currency:'Currency (optional)',canonicalId:'Canonical transaction ID (optional)'};
const currencies = new Intl.NumberFormat('en-ET',{minimumFractionDigits:2,maximumFractionDigits:2});
const etb = cents => 'ETB ' + currencies.format(Number(cents || 0)/100);
const date = value => value ? new Date(value).toLocaleString('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'}) : '—';
const count = value => Number(value || 0).toLocaleString();
const statusLabel = {VERIFIED:'Verified',FAILED:'Failed',DUPLICATE:'Duplicate',UNAVAILABLE:'Unavailable',UNVERIFIED:'Unverified'};
async function api(path,body) {
  let response;
  try {
    response = await fetch('/api'+path,body===undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  } catch {
    throw Error('Cannot reach the ETHIO verfy API. Check the connection and retry.');
  }
  const data = await response.json().catch(()=>null);
  if (!response.ok || data===null) {
    const fallback = {403:'Administrator access is required.',429:'Too many requests. Wait a minute and retry.'};
    const error = Error(data?.message || fallback[response.status] || 'The ETHIO verfy API did not return a valid response.');
    error.status=response.status;
    throw error;
  }
  return data;
}
function Badge({status,label=statusLabel[status]}) {
  return <span className={'badge '+status.toLowerCase()}>{status==='VERIFIED' ? <Check size={13}/> : status==='UNAVAILABLE' ? <Clock3 size={13}/> : <CircleAlert size={13}/>} {label}</span>;
}
function Login({onLogin,staffSetup,onStaffSetup}) {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(event){
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try { onLogin(await api('/login',{user:data.get('user'),password:data.get('password')})); }
    catch(error){setError(error.message);}
    finally {setBusy(false);}
  }
  return <main className="login"><form className="panel login-card" onSubmit={submit}>
    <Brand/><h1>{staffSetup?'Administrator sign-in':'Staff sign-in'}</h1><p>{staffSetup?'Sign in with your administrator account to manage staff.':'Use your staff username and password. Ask your administrator for an account if you don’t have one.'}</p>
    <label>Username<input name="user" autoComplete="username" autoCapitalize="none" spellCheck="false" required/></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" required/></label>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in'} <ChevronRight size={17}/></button>
    <button type="button" className="secondary" disabled={busy} onClick={()=>{setError('');onStaffSetup();}}>{staffSetup?'Back to staff sign-in':'Manage staff accounts (admin)'}</button>
  </form></main>;
}
function Brand(){return <div className="brand"><img src={brandLogo} alt="ETHIO verify - Payment Operations" width={1792} height={592}/></div>;}
function Verify({providers,config,shift,refresh,action,account,configureProvider}){
  const [reference,setReference]=useState('');
  const [expectedAmount,setExpectedAmount]=useState('');
  const [provider,setProvider]=useState('');
  const [error,setError]=useState('');
  const [result,setResult]=useState(null);
  const [ocr,setOcr]=useState(null);
  const [imageError,setImageError]=useState('');
  const [reading,setReading]=useState(false);
  const [imageProvider,setImageProvider]=useState('');
  const [camera,setCamera]=useState(false);
  const [cameraReady,setCameraReady]=useState(false);
  const [preview,setPreview]=useState('');
  const [busy,setBusy]=useState('');
  const video=useRef(null);
  const upload=useRef(null);
  const stream=useRef(null);
  const imageUrl=useRef('');
  useEffect(()=>()=>URL.revokeObjectURL(imageUrl.current),[]);
  const [verificationMode,setVerificationMode]=useState('live');
  const choices=providers.filter(p=>verificationMode==='demo' ? p.id==='demo' : p.id!=='demo');
  const enabled=choices.filter(p=>p.enabled);
  const selected=choices.some(p=>p.id===provider) ? provider : enabled[0]?.id || choices[0]?.id || '';
  const selectedReady=choices.some(p=>p.id===selected && p.enabled);
  const activeShift=Boolean(shift && !shift.closed);
  const imageReference=(ocr?.link_provider === imageProvider && ocr?.receipt_url) || ocr?.transaction_id || '';
  const imageDestination=choices.find(item=>item.id===imageProvider);
  useEffect(()=>{
    if (!camera) return;
    let cancelled=false;
    async function start(){
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error();
        const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
        if(cancelled){media.getTracks().forEach(t=>t.stop());return;}
        stream.current=media;
        video.current.srcObject=media;
      }catch(error){
        if(!cancelled){
          setImageError(error.name==='NotAllowedError' ? 'Camera access was blocked. Allow camera access in your browser or upload a photo.' : 'Camera unavailable. Check that a camera is connected and open the app on HTTPS or localhost, or upload a photo.');
          setCamera(false);
        }
      }
    }
    start();
    return ()=>{cancelled=true;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;};
  },[camera]);
  async function scan(file){
    if(!file || busy || reading)return;
    setResult(null);setError('');
    setImageError('');setOcr(null);setImageProvider('');
    URL.revokeObjectURL(imageUrl.current);
    imageUrl.current='';
    setPreview('');
    const maxImageBytes=config.maxImageBytes || 5*1024*1024;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>maxImageBytes){
      setImageError('Choose a JPEG, PNG, or WebP image up to '+(maxImageBytes/1024/1024)+' MB.');
      return;
    }
    imageUrl.current=URL.createObjectURL(file);
    setPreview(imageUrl.current);
    if(!config.ocr){setImageError('Automatic image reading is unavailable. Contact the administrator to enable it.');return;}
    setReading(true);
    try {
      const encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
      const data=await api('/ocr',{mime:file.type,data:encoded.split(',')[1]});
      setOcr(data);
      const normalizeProvider = value => (value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
      const hint = normalizeProvider(data.provider);
      const aliases = {
        cbe:['CBE Mobile','የኢትዮጵያ ንግድ ባንክ'], boa:['BOA Mobile','Abyssinia Bank'],
        dashen:['Dashen Super App'], siinqee:['Siinqee Bank SC'], bunna:['Bunna Bank'],
        zamzam:['ZamZam Bank SC'], ahadu:['Ahadu Bank SC'], berhan:['Berhan Bank SC'],
        telebirr:['ቴሌብር','Ethio Telecom Telebirr'], mpesa:['Safaricom M-PESA','M-PESA'],
        ebirr:['E-Birr Wallet'], 'kaafi-ebirr':['KAAFI e-Birr Wallet'], 'coopay-ebirr':['Coopay','Coopay e-Birr Wallet']
      };
      const matches = choices.filter(item => hint && [item.id,item.name,...(aliases[item.id] || [])].some(name=>normalizeProvider(name)===hint));
      const linked = choices.find(item=>item.id===data.link_provider);
      const conflict = linked && matches.length && !matches.some(item=>item.id===linked.id);
      const match = conflict ? null : linked || (matches.length === 1 ? matches[0] : null);
      const lookupInput = linked && !conflict ? data.receipt_url : data.transaction_id;
      if(match){setImageProvider(match.id);setProvider(match.id);}
      if(!lookupInput && !conflict){
        setImageError('No readable reference. Upload a clearer receipt or enter the reference manually.');
      }else if(!match){
        setImageError('Select the issuing bank or wallet to check this reference.');
      }else{
        await verify(match.id,lookupInput,'image');
      }
    }catch(error){setImageError(error.message || 'Image could not be read.');}
    finally{setReading(false);}
  }
  function capture(){
    const frame=video.current;
    if(!frame?.videoWidth)return;
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1600/frame.videoWidth);
    canvas.width=Math.round(frame.videoWidth*scale);canvas.height=Math.round(frame.videoHeight*scale);
    canvas.getContext('2d').drawImage(frame,0,0,canvas.width,canvas.height);
    setCameraReady(false);
    canvas.toBlob(blob=>{
      setCamera(false);
      if(blob)scan(blob);
      else setImageError('Could not capture a photo. Try again or upload an image.');
    },'image/jpeg',0.9);
  }
  async function verify(destination,transactionReference,source){
    const reportError=source==='image' ? setImageError : setError;
    reportError('');
    if(!expectedAmount || Number(expectedAmount)<=0){reportError('Enter the expected amount first.');return;}
    const ref=transactionReference.trim();
    const chosen=destination==='auto' ? {id:'auto',name:'Detected provider',enabled:true} : choices.find(item=>item.id===destination);
    if(!chosen){reportError('Select the bank or wallet for this transaction.');return;}
    if(!ref){reportError('Enter a transaction reference or read one from an image.');return;}
    if(destination==='demo' && !ref.startsWith('DEMO-')){
      reportError('Demo provider only checks sample references. Select an enabled bank or wallet to check a real payment.');
      return;
    }
    setResult(null);setBusy(source);
    try{
      const live = activeShift;
      if(!live)throw Error('Open a shift before verifying.');
      const checked = await api('/verify',{provider:destination,reference:ref,expectedAmount});
      setResult({...checked,providerName:checked.providerName || chosen.name,reference:ref});
      if(live)await refresh();
    }
    catch(error){reportError(error.message);}
    finally{setBusy('');}
  }
  return <div className="verify-layout">
    <section className="panel work-panel">
      <div className="section-title"><span className="icon-box"><FileSearch size={20}/></span><div><h2>New verification</h2><p>Scan a receipt or enter its transaction reference.</p></div></div>
      <label>Verification mode<select value={verificationMode} disabled={!!busy||reading} onChange={event=>{setVerificationMode(event.target.value);setProvider('');setImageProvider('');setResult(null);setError('');}}>
        <option value="live">Real bank or wallet</option>
        {config.demo && <option value="demo">Demo samples</option>}
      </select></label>
      <label>Expected amount (ETB)<input type="number" min="0.01" step="0.01" required value={expectedAmount} onChange={e=>setExpectedAmount(e.target.value)} placeholder="0.00"/></label>
      <div className="scan-area">
        {camera ? <><video ref={video} autoPlay playsInline muted onLoadedData={()=>setCameraReady(true)}/><div className="row center"><button className="primary" disabled={!cameraReady} onClick={capture}><Camera size={17}/> {cameraReady?'Capture image':'Waiting for camera'}</button><button className="secondary" onClick={()=>setCamera(false)}>Cancel</button></div></> :
        <>{preview ? <img className="max-h-72 max-w-full rounded-lg object-contain" src={preview} alt="Receipt preview" onError={()=>{setPreview('');setImageError('This image could not be opened. Try another file.');}}/> : <div className="scan-icon"><Camera size={26}/></div>}
        <strong>{reading?'Reading receipt…':'Scan a receipt'}</strong><p>{config.ocr?'Upload or capture a screenshot to read the transaction. During an open shift, an enabled provider is checked automatically.':'Preview a receipt and enter its reference manually. Automatic reading requires a Gemini API key.'}</p><div className="row center">
          <button className="secondary" disabled={reading||!!busy} onClick={()=>{setImageError('');setCameraReady(false);setCamera(true);}}><Camera size={17}/> Open camera</button>
          <button className="secondary" disabled={reading||!!busy} onClick={()=>upload.current.click()}><ImageUp size={17}/> Upload image</button>
        </div></>}
        <input hidden ref={upload} type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{scan(e.target.files[0]);e.target.value='';}}/>
      </div>
      {imageError && <p className="error" role="alert">{imageError}</p>}
      {ocr && <div className="notice stack">
        <strong>Transaction read from screenshot</strong>
        <dl>{Object.entries({Provider:ocr.provider,Reference:imageReference,Amount:ocr.amount,Sender:ocr.sender_name,Receiver:ocr.receiver_account,Date:ocr.timestamp}).filter(([,value])=>value).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <label>Provider for this image<select disabled={reading || !!busy} value={imageDestination?.id || ''} onChange={event=>{setImageProvider(event.target.value);setImageError('');}}>
          <option value="">Select the issuer shown on the receipt</option>
          {choices.map(item=><option key={item.id} value={item.id}>{item.name}{item.enabled?'':' — Setup required'}</option>)}
        </select></label>
        <div className="row">
          <button className="primary" disabled={reading || !!busy} onClick={()=>verify(imageDestination?.id,imageReference,'image')}>{busy==='image'?'Checking receipt…':'Verify from image'}</button>
          <button className="secondary" disabled={!!busy} onClick={()=>{setReference(imageReference);if(imageDestination)setProvider(imageDestination.id);setError('');}}>Use in manual entry</button>
        </div>
        {imageDestination && !imageDestination.enabled && <div role="status">
          <p>Save your business receiving account number and holder name for {imageDestination.name}. The receipt receiver is checked against this saved account.</p>
          {account.role==='admin' ? <Destinations key={imageDestination.id} providers={providers} refresh={refresh} initialProvider={imageDestination.id}/> : <p>An administrator can save these two details in Destinations.</p>}
        </div>}
      </div>}
      {!activeShift && <div className="notice row"><span>Open a shift to verify payments from an image or a reference.</span><button className="secondary" onClick={()=>action('/shift/open',{})}>Open shift</button></div>}
      {false && <p role="status" className="notice">This bank needs its receiving account saved by an administrator in Destinations before payments can be checked.</p>}
      {false && account.role==='admin' && <button className="secondary" onClick={()=>configureProvider(selected)}>Configure selected bank</button>}
      <form onSubmit={event=>{event.preventDefault();verify(verificationMode==='demo' ? 'demo' : reference.trim()===imageReference && imageDestination ? imageDestination.id : 'auto',reference,'manual');}} className="manual">
        <h3>Verify by transaction reference</h3>
        <div className="form-grid"><label>Transaction reference<input placeholder="Enter reference or paste receipt link" value={reference} onChange={e=>setReference(e.target.value)} required maxLength={2048} autoComplete="off" autoCapitalize="off" spellCheck="false"/></label></div>
        {false && <p>Use the Receipt ID or share link from CBE Mobile. Older FT receipts may require the full lookup token.</p>}
        {false && !selectedReady && !(imageReference && imageDestination?.id==='cbe') && <CbeManualReview/>}
        <button className="primary wide" disabled={reading || !!busy}><ShieldCheck size={19}/>{busy==='manual'?'Checking payment…':'Verify payment'}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {verificationMode==='demo' && <div className="demo-note">Try <button className="text-button" onClick={()=>{setProvider('demo');setReference('DEMO-1001');}}>DEMO-1001</button> with the demo provider. Submit it twice to test duplicate detection.</div>}
    </section>
    <div className="stack">
      <section className="panel side-panel"><div className="section-title"><span className="icon-box"><ShieldCheck size={19}/></span><div><h2>Verification result</h2><p aria-live="polite">{result ? 'Latest verification attempt' : 'Results appear here after you verify.'}</p></div></div>
        {result ? <div className="result" aria-live="polite"><Badge status={result.status} label={result.reason==='RECIPIENT_MISMATCH' ? 'Recipient mismatch' : undefined}/><p>{result.providerName} · {result.reference}</p>
          {result.status==='VERIFIED' ? <><p>Payment verified for your receiving account.</p><dl><dt>Verified amount</dt><dd className="result-amount">{etb(result.amount)}</dd><dt>Sender</dt><dd>{result.sender}</dd><dt>Transaction time</dt><dd>{date(result.timestamp)}</dd></dl></> : <p>{result.message}</p>}
          {result.previous && <p>Previously verified by <strong>{result.previous.cashier}</strong> on {date(result.previous.at)}.</p>}</div> : <div className="result empty-result"><ShieldCheck size={29}/><span>Awaiting a transaction</span></div>}
      </section>
      <section className="panel side-panel"><div className="section-title"><span className="icon-box"><Wallet size={19}/></span><div><h2>Cashier shift</h2><p>{shift && !shift.closed ? 'Opened '+date(shift.opened) : 'Open a shift to verify payments.'}</p></div></div>
        {shift && !shift.closed ? <div className="shift-summary"><span>Net expected</span><strong>{etb(Number(shift.incoming)-Number(shift.outgoing))}</strong></div> : <button className="secondary wide" onClick={()=>action('/shift/open',{})}>Open shift</button>}</section>
    </div>
  </div>;
}
function Chart({title,data,hourly=false}){
  return <section className="panel chart"><h2>{title}</h2>{data.length ? <div className="chart-frame"><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{left:-21,right:8,top:8,bottom:0}}><CartesianGrid stroke="#e5e5e5" vertical={false}/><XAxis dataKey={hourly?'hour':'day'} tickFormatter={x=>hourly?x+':00':x.slice(5)} tick={{fontSize:11}}/><YAxis allowDecimals={false} tick={{fontSize:11}}/><Tooltip/><Bar name={hourly?'Attempts':'Verified'} dataKey={hourly?'count':'verified'} fill={hourly?'#252525':'#087452'} radius={[3,3,0,0]}/>{!hourly&&<Bar name="Failed" dataKey="failed" fill="#a81938" radius={[3,3,0,0]}/>}</BarChart></ResponsiveContainer></div>:<p className="empty-chart">No verification attempts in this period.</p>}</section>;
}
function Audit({data,providers,period,setPeriod,status,setStatus,search,setSearch}){
  const names=Object.fromEntries(providers.map(p=>[p.id,p.name]));
  const metrics=[['Verified volume',etb(data.kpis.volume),Wallet],['Successful',count(data.kpis.verified),ShieldCheck],['Failed',count(data.kpis.failed),CircleAlert],['Duplicates blocked',count(data.kpis.duplicate),FileSearch]];
  return <div className="stack"><div className="row right"><label className="inline-label">Period<select value={period} onChange={e=>setPeriod(e.target.value)}><option value="today">Today</option><option value="week">Last 7 days</option></select></label></div>
    <div className="kpis">{metrics.map(([label,value,Icon])=><section className="panel metric" key={label}><span>{label}<Icon size={18}/></span><strong>{value}</strong></section>)}</div>
    <div className="chart-grid"><Chart title="Verified vs. failed" data={data.chart.map(d=>({...d,verified:+d.verified,failed:+d.failed}))}/><Chart title="Peak transaction hours" data={data.hours.map(d=>({...d,count:+d.count}))} hourly/></div>
    <section className="panel table-panel"><div className="table-heading"><div><h2>Audit log</h2><p>Latest 50 matching verification attempts</p></div><div className="row filters"><label className="search"><Search size={16}/><input aria-label="Search audit" placeholder="Search reference or cashier" value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>{Object.entries(statusLabel).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div></div>
      <div className="table-scroll"><table><thead><tr>{['Timestamp','Cashier','Provider','Reference','Amount','Status'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{data.audit.map(row=><tr key={row.id}><td>{date(row.at)}</td><td>{row.cashier}</td><td>{names[row.provider] || row.provider}</td><td><code>{row.reference}</code></td><td>{row.amount===null?'—':etb(row.amount)}</td><td><Badge status={row.status}/></td></tr>)}{!data.audit.length&&<tr><td colSpan="6">No matching attempts.</td></tr>}</tbody></table></div>
    </section></div>;
}
function Shift({shift,action}){
  const [busy,setBusy]=useState(false);
  const active=shift && !shift.closed;
  async function run(path,body){
    setBusy(true);
    try{return await action(path,body);}
    finally{setBusy(false);}
  }
  async function payout(event){
    event.preventDefault();
    const form=event.currentTarget;
    const data=new FormData(form);
    if(await run('/shift/out',{amount:data.get('amount'),note:data.get('note')}))form.reset();
  }
  return <div className="stack"><section className="panel work-panel"><div className="table-heading no-pad"><div><h2>{active?'Open shift':shift?'Last closed shift':'No shift yet'}</h2><p>{shift?(active?'Opened '+date(shift.opened):'Closed '+date(shift.closed)):'Open a shift to record incoming payments and payouts.'}</p></div>
    <button disabled={busy} className={active?'secondary':'primary'} onClick={()=>run(active?'/shift/close':'/shift/open',{})}>{active?'Close shift':'Open shift'}</button></div>
    {shift&&<div className="cash-grid">{[['IN · Verified receipts',shift.incoming,ArrowDownLeft],['OUT · Settlements',shift.outgoing,ArrowUpRight],['Net expected',Number(shift.incoming)-Number(shift.outgoing),Wallet]].map(([label,value,Icon])=><div className="shift-summary" key={label}><span><Icon size={15}/> {label}</span><strong>{etb(value)}</strong></div>)}</div>}</section>
    {active&&<form className="panel work-panel stack" onSubmit={payout}><h2>Record payout or settlement</h2><div className="form-grid"><label>Amount (ETB)<input name="amount" inputMode="decimal" placeholder="0.00" required/></label><label>Reason<input name="note" maxLength={200} required/></label></div><button className="primary" disabled={busy}>Record OUT</button></form>}
    {shift&&<section className="panel table-panel"><div className="table-heading"><h2>Recent settlements</h2></div><div className="table-scroll"><table><thead><tr><th>Timestamp</th><th>Reason</th><th>Amount</th></tr></thead><tbody>{shift.payouts.map((entry,index)=><tr key={index}><td>{date(entry.at)}</td><td>{entry.note}</td><td>{etb(entry.amount)}</td></tr>)}{!shift.payouts.length&&<tr><td colSpan="3">No payouts recorded.</td></tr>}</tbody></table></div></section>}
  </div>;
}
function CbeManualReview(){
  return <div className="notice">
    <strong>Check the credit in CBE</strong>
    <p>In the receiving account, open Recent transactions or enter the reference on the Deal Slip page. Match the incoming amount and reference to this sale. This review leaves the payment unverified in ETHIO verfy.</p>
    <a href="https://cbeib.cbe.com.et/" target="_blank" rel="noopener noreferrer">Open CBE Internet Banking</a>
  </div>;
}
const providerHelp={
  cbe:'Use the CBE Mobile Receipt ID or share link. Confirm the JSON response and required request headers with a real receipt. Legacy FT receipts can require a different endpoint and full lookup token.',
  boa:'Use the complete lookup value from the bank receipt link. Confirm whether its account digits are part of that value.',
  dashen:'Use the receipt reference or matching Dashen receipt link. Map the fields from the returned HTML.',
  siinqee:'Use the SMS reference with its original capitalization. Confirm whether your receipt response is HTML or PDF.',
  bunna:'Use the advice token from the receipt link. Map the actual JSON response fields.',
  zamzam:'Use the invoice receipt ID. Confirm the receiving account and payment direction. Date-only values need a date-format adapter.',
  ahadu:'A complete receipt path is required. For text PDFs, map exact labels from the receipt.',
  berhan:'A complete receipt path is required. For text PDFs, map exact labels from the receipt.',
  telebirr:'Use the receipt reference or link. Map the HTML fields and your receiving number. Test network access from the computer running the server.',
  mpesa:'Inspect the actual response first. If the JSON contains an encoded PDF, an adapter is required before this provider can verify payments.',
  ebirr:'Use the exact tenant path from the receipt link and map the receiving account.',
  'kaafi-ebirr':'Use the Kaafi tenant path from a real receipt link. Configure one provider key for this receipt namespace.',
  'coopay-ebirr':'Use the Coopay tenant path from a real receipt link. Configure one provider key for this receipt namespace.'
};
function Destinations({providers,refresh,initialProvider}){
  const choices=providers.filter(p=>p.id!=='demo');
  const [selected,setSelected]=useState(initialProvider || choices[0]?.id || '');
  const current=choices.find(p=>p.id===selected);
  const [accountNumber,setAccountNumber]=useState(current?.accountNumber || current?.suffix || '');
  const [holderName,setHolderName]=useState(current?.holderName || '');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  function select(id){
    const next=choices.find(p=>p.id===id);
    setSelected(id);setAccountNumber(next?.accountNumber || next?.suffix || '');
    setHolderName(next?.holderName || '');setMessage('');
  }
  async function save(event){
    event.preventDefault();setBusy(true);setMessage('');
    try{
      await api('/destinations',{id:selected,accountNumber,holderName});
      await refresh();setMessage('Receiving account saved. Verification enabled.');
    }catch(error){setMessage(error.message);}
    finally{setBusy(false);}
  }
  return <form className="panel work-panel stack" onSubmit={save}>
    <h2>Receiving account</h2>
    <label>Bank or wallet<select value={selected} onChange={e=>select(e.target.value)}>{choices.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <label>Account number<input required inputMode="numeric" value={accountNumber} onChange={e=>setAccountNumber(e.target.value)}/></label>
    <label>Account holder name<input required maxLength={180} value={holderName} onChange={e=>setHolderName(e.target.value)}/></label>
    <button className="primary" disabled={busy || !current}>Save receiving account</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
const roleLabel = {admin:'Administrator',cashier:'Cashier'};

function Profile({account,onUpdate}){
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState({});
  const [passwordBusy,setPasswordBusy]=useState(false);
  const [passwordResult,setPasswordResult]=useState({});
  async function save(event){
    event.preventDefault();
    const {name}=Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setResult({});
    try {
      onUpdate(await api('/me',{name}));
      setResult({message:'Profile saved.'});
    } catch(error) {
      setResult({error:error.message});
    } finally {
      setBusy(false);
    }
  }
  async function changePassword(event){
    event.preventDefault();
    const form=event.currentTarget;
    const {currentPassword,newPassword,confirmPassword}=Object.fromEntries(new FormData(form));
    setPasswordResult({});
    if(newPassword!==confirmPassword){
      setPasswordResult({error:'The new passwords do not match.'});
      return;
    }
    setPasswordBusy(true);
    try {
      const response=await api('/me/password',{currentPassword,newPassword});
      form.reset();
      setPasswordResult({message:response.message});
    } catch(error) {
      setPasswordResult({error:error.message});
    } finally {
      setPasswordBusy(false);
    }
  }
  return <div className="stack"><form className="panel work-panel stack" onSubmit={save}>
    <label>Username<input value={account.id} readOnly/></label>
    <label>Role<input value={roleLabel[account.role]} readOnly/></label>
    <label>Display name<input name="name" defaultValue={account.name} maxLength={100} required/></label>
    {result.error&&<p className="error" role="alert">{result.error}</p>}
    {result.message&&<p role="status">{result.message}</p>}
    <button className="primary" disabled={busy}>{busy?'Saving.':'Save profile'}</button>
  </form>
  <form className="panel work-panel stack" onSubmit={changePassword}>
    <h2>Change password</h2>
    <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" maxLength={1024} required disabled={passwordBusy}/></label>
    <label>New password<input name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={passwordBusy} aria-describedby="password-help"/></label>
    <small id="password-help">Use 12-128 characters.</small>
    <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={passwordBusy}/></label>
    {passwordResult.error&&<p className="error" role="alert">{passwordResult.error}</p>}
    {passwordResult.message&&<p role="status">{passwordResult.message}</p>}
    <button className="primary" disabled={passwordBusy}>{passwordBusy?'Changing password.':'Change password'}</button>
  </form></div>;
}

function Staff(){
  const [accounts,setAccounts]=useState(null);
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState({});
  useEffect(()=>{
    let active=true;
    api('/staff').then(rows=>{if(active)setAccounts(rows);})
      .catch(error=>{if(active)setResult({error:error.message});});
    return ()=>{active=false;};
  },[]);
  async function create(event){
    event.preventDefault();
    const form=event.currentTarget;
    const data=Object.fromEntries(new FormData(form));
    setBusy(true);
    setResult({});
    try {
      const account=await api('/staff',data);
      setAccounts(rows=>[...rows,account].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id)));
      form.reset();
      setResult({message:'Staff account created for '+account.id+'. They can now sign in with this username and the password you provided.'});
    } catch(error) {
      setResult({error:error.message});
    } finally {
      setBusy(false);
    }
  }
  return <div className="verify-layout">
    <form className="panel work-panel stack" onSubmit={create}>
      <h2>Add staff member</h2>
      <label>Display name<input name="name" maxLength={100} required/></label>
      <label>Username<input name="id" autoComplete="off" spellCheck="false" required aria-describedby="staff-username-help"/></label>
      <small id="staff-username-help">Use 1–40 characters. Start with a letter or number. Dots, underscores, and hyphens are allowed. Capitalization does not matter.</small>
      <label>Role<select name="role"><option value="cashier">Cashier</option><option value="admin">Administrator</option></select></label>
      <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
      {result.error&&<p className="error" role="alert">{result.error}</p>}
      {result.message&&<p role="status">{result.message}</p>}
      <button className="primary" disabled={busy||!accounts}>{busy?'Creating…':'Create account'}</button>
    </form>
    <section className="panel side-panel stack"><h2>Staff accounts</h2>
      {accounts?.map(({id,name,role})=><div key={id}><strong>{name}</strong><p>{id} · {roleLabel[role]}</p></div>)}
      {!accounts&&!result.error&&<p role="status">Loading staff accounts…</p>}
    </section>
  </div>;
}

const pages=[['verify','Verify payment',LayoutDashboard,'Check a transaction before accepting payment.'],['audit','Analytics & audit',BarChart3,'Track payment checks and review cashier activity.'],['shift','Shift & cashflow',Wallet,'Reconcile verified payments and cashier settlements.'],['destinations','Destinations',Settings,'Manage bank and wallet receipt portals.',true],['staff','Staff accounts',Users,'Create cashier and administrator accounts.',true],['profile','My profile',UserRound,'View your account and update your display name.']];
function App(){
  const [loginTarget,setLoginTarget]=useState('verify');
  const [config,setConfig]=useState({});const [account,setAccount]=useState(null);const [ready,setReady]=useState(false);
  const [setupProvider,setSetupProvider]=useState('');
  const [page,setPage]=useState('verify');const [providers,setProviders]=useState([]);const [data,setData]=useState({kpis:{},chart:[],hours:[],audit:[],shift:null});
  const [period,setPeriod]=useState('today');const [status,setStatus]=useState('');const [search,setSearch]=useState('');
  const [error,setError]=useState('');const [menu,setMenu]=useState(false);
  const [loadError,setLoadError]=useState('');
  const requestVersion=useRef(0);
  function resetSession(){
    ++requestVersion.current;
    setAccount(null);setPage('verify');setLoginTarget('verify');setMenu(false);
    setData({kpis:{},chart:[],hours:[],audit:[],shift:null});
    setProviders([]);setPeriod('today');setStatus('');setSearch('');
    setError('');setLoadError('');
  }
  async function initialize(){
    setLoadError('');
    try {
      const [settings,user]=await Promise.all([
        api('/config'),
        api('/me').catch(error=>{if(error.status===401)return null;throw error;})
      ]);
      setConfig(settings);setAccount(user);setReady(true);
    } catch(error) {
      setLoadError(error.message);
    }
  }
  useEffect(()=>{initialize();},[]);
  const refreshCurrent=useRef(null);
  refreshCurrent.current=async function(){
    if(!account)return;
    const version=++requestVersion.current;
    const params=new URLSearchParams({period,status,search});
    try {
      const [next,choices]=await Promise.all([api('/dashboard?'+params),api('/destinations')]);
      if(version===requestVersion.current){setData(next);setProviders(choices);setLoadError('');}
    } catch(error) {
      if(version!==requestVersion.current)return;
      if(error.status===401)resetSession();
      else setLoadError(error.message);
    }
  };
  const refresh=()=>refreshCurrent.current();
  useEffect(()=>{
    if(!account)return;
    const load=()=>refresh();
    const first=setTimeout(load,search?220:0);
    const timer=setInterval(load,5000);
    return ()=>{clearTimeout(first);clearInterval(timer);++requestVersion.current;};
  },[account,period,status,search]);
  async function action(path,body){
    setError('');
    try{await api(path,body);await refresh();return true;}
    catch(error){setError(error.message);return false;}
  }
  async function logout(){
    try {await api('/logout',{});resetSession();}
    catch(error){if(error.status===401)resetSession();else setError(error.message);}
  }
  if(!ready)return <main className="login">{loadError
    ? <div className="panel login-card"><p role="alert" className="error">{loadError}</p><button className="primary" onClick={initialize}>Retry connection</button></div>
    : 'Loading ETHIO verfy.'}</main>;
  if(!account)return <Login staffSetup={loginTarget==='staff'} onStaffSetup={()=>setLoginTarget(current=>current==='staff'?'verify':'staff')} onLogin={user=>{
    setPage(loginTarget==='staff'&&user.role==='admin'?'staff':'verify');
    setAccount(user);
    setLoginTarget('verify');
  }}/>;
  const [,title,,intro]=pages.find(p=>p[0]===page);
  return <div className="shell">
    <aside className={menu?'sidebar show':'sidebar'}><Brand/><nav aria-label="Workspace">{pages.filter(([, , , , adminOnly])=>!adminOnly||account.role==='admin').map(([id,label,Icon])=><button className={page===id?'nav active':'nav'} aria-current={page===id?'page':undefined} key={id} onClick={()=>{setPage(id);setMenu(false);setError('');}}><Icon size={18}/>{label}</button>)}</nav>
      <div className="staff"><div className="avatar">{account.name.split(' ').slice(0,2).map(part=>part[0]).join('')}</div><div><strong>{account.name}</strong><small>{account.role==='admin'?'Administrator':'Cashier'}</small></div><button className="icon-button" aria-label="Sign out" onClick={logout}><LogOut size={17}/></button></div>
    </aside>
    <div className="workspace"><header className="topbar"><button className="icon-button mobile-menu" aria-label={menu?'Close menu':'Open menu'} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button><Brand/><div className="env"><Activity size={15}/>{providers.some(p=>p.id!=='demo' && p.enabled)?'Live providers enabled':'Live provider setup required'}</div></header>
      <main className="content"><div className="page-heading"><h1>{title}</h1><p>{intro}</p></div>{error&&<p role="alert" className="error">{error}</p>}{loadError&&<p role="alert" className="error">Workspace refresh failed. {loadError}</p>}
      {page==='verify'&&<Verify providers={providers} config={config} shift={data.shift} refresh={refresh} action={action} account={account} configureProvider={id=>{setSetupProvider(id);setPage('destinations');}}/>}
      {page==='audit'&&<Audit {...{data,providers,period,setPeriod,status,setStatus,search,setSearch}}/>}
      {page==='shift'&&<Shift shift={data.shift} action={action}/>}
      {page==='destinations'&&<Destinations providers={providers} refresh={refresh} initialProvider={setupProvider}/>}
      {page==='staff'&&account.role==='admin'&&<Staff/>}
      {page==='profile'&&<Profile account={account} onUpdate={updated=>setAccount(current=>current?.id===updated.id?updated:current)}/>}
      </main></div>
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);


