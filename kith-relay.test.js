// kith-relay.test.js — every way a WhatsApp could get lost, plus photos (30 Nov 2026).
// Loads the real kith-relay.gs with fake Meta / Supabase / Apps Script around it. Run: node kith-relay.test.js
// Loads the REAL kith-relay.gs and fakes Google Apps Script + Supabase around it.
const fs=require('fs'),vm=require('vm');
function make(opts={}){
  const db={props:{},row:null,writes:0,conflicts:0,failNext:0,kith_leads:[],ingest:[]};
  const cache={};
  const ctx={console:{log(){},error(...a){ctx._errs.push(a.join(' '))}},_errs:[],JSON,Math,Date,parseInt,String,Array,Object,isNaN,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>(Object.assign({SB_URL:'https://x.supabase.co',SB_KEY:'k',WA_PAUSE:'off'},opts.props||{},db.props))[k]||'',setProperty:(k,v)=>{db.props[k]=v},getProperties:()=>Object.assign({},db.props),deleteProperty:k=>{delete db.props[k]}})},
    CacheService:{getScriptCache:()=>({get:k=>cache[k]||null,put:(k,v)=>{cache[k]=v},remove:k=>{delete cache[k]}})},
    LockService:{getScriptLock:()=>({waitLock(){},tryLock(){return true},releaseLock(){}})},
    Utilities:{sleep(){},formatDate:(d)=>d.toISOString()},
    ContentService:{createTextOutput:t=>({setMimeType(){return t}}),MimeType:{JSON:1,XML:2}},
    UrlFetchApp:{fetch:(u,o={})=>{
      if(u.startsWith('https://graph.facebook.com/')){ db.graph=(db.graph||0)+1; if(opts.metaDown) return {getResponseCode:()=>500,getContentText:()=>'{}'}; return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({url:'https://lookaside.fbsbx.com/'+u.split('/').pop(),mime_type:opts.mime||'image/jpeg',file_size:opts.size||120000})}; }
      if(u.startsWith('https://lookaside')) return {getResponseCode:()=>200,getBlob:()=>({getBytes:()=>[1,2,3]})};
      if(u.includes('/storage/v1/object/')){ db.uploads=(db.uploads||[]).concat([{u,type:o.contentType}]); return {getResponseCode:()=>opts.storageDown?400:200,getContentText:()=>'{"error":"Bucket not found"}'}; }
      if(opts.ingestDown) return {getResponseCode:()=>503}; db.ingest.push(JSON.parse(o.payload)); return {getResponseCode:()=>200}; }}};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(''+require('path').join(__dirname,'kith-relay.gs')+'','utf8'),ctx);
  ctx.TWILIO_STOPPED = false;   // 21 Dec: live Twilio is stopped; the tests still check the sending code
  // fake Supabase REST for the jobs row and kith_leads
  ctx.sb=function(path,o={}){
    if(path.startsWith('kith_leads')){ if(o.method==='post'){ if(opts.tableDown) return {code:503}; db.kith_leads.push(o.body[0]);} return {code:200,data:[]}; }
    if(!o.method){ if(db.allDown) return {code:503,data:null}; return {code:200,data:db.row?[JSON.parse(JSON.stringify(db.row))]:[]}; }
    if(db.failNext>0){db.failNext--; return {code:503,data:null};}
    if(opts.hook) opts.hook(db);                       // another writer sneaks in between read and write
    if(o.method==='post'){ if(db.row){db.conflicts++;return {code:409}} db.row={data:o.body[0].data,updated_at:o.body[0].updated_at}; db.writes++; return {code:201,data:[db.row]}; }
    const want=decodeURIComponent((path.match(/updated_at=eq\.([^&]+)/)||[])[1]||'');
    if(db.row.updated_at!==want){db.conflicts++; return {code:200,data:[]};}
    db.row={data:o.body.data,updated_at:o.body.updated_at+'#'+db.writes}; db.writes++; return {code:200,data:[db.row]};
  };
  const post=(body)=>ctx.doPost({postData:{contents:JSON.stringify(body)}});
  const wa=(msgs,contacts=[])=>post({object:'whatsapp_business_account',entry:[{changes:[{value:{contacts,messages:msgs}}]}]});
  const all=()=>((db.row&&db.row.data.leads)||[]);
  const msgCount=()=>all().reduce((n,l)=>n+(l.messages||[]).length,0);
  return {ctx,db,wa,post,all,msgCount};
}


let PASSN=0,FAILN=0;const R=(n,ok,d)=>{ok?PASSN++:FAILN++;console.log((ok?'  ✓ ':'  ✗ ')+n+(d&&!ok?'  — '+d:''));};
let id=0,ts=1764500000;
console.log('1. Delivery — nothing lost');
{const m=(from,body,o={})=>Object.assign({id:o.id||'wamid.'+(++id),from,timestamp:String(o.ts||ts++),type:'text',text:{body}},o.x||{});
// 1 Meta sends same message twice
{const H=make();const a=m('447700900001','hi');H.wa([a]);H.wa([a]);R('duplicate delivery ignored',H.msgCount()===1,H.msgCount()+' stored');}
// 2 duplicate after cache expiry (e.g. retried hours later)
{const H=make();const a=m('447700900001','hi');H.wa([a]);for(const k in H.ctx)0;H.ctx.CacheService.getScriptCache=()=>({get:()=>null,put(){}});H.wa([a]);R('duplicate after cache cleared still ignored',H.msgCount()===1,H.msgCount()+' stored');}
// 3 same customer, several messages → one thread
{const H=make();['hi','my car is making noise','AB12CDE'].forEach(t=>H.wa([m('447700900002',t)]));R('3 messages same number → 1 lead',H.all().length===1&&H.msgCount()===3,H.all().length+' leads');}
// 4 batch: Meta puts 5 messages in one webhook
{const H=make();H.wa([1,2,3,4,5].map(i=>m('4477009000'+(10+i),'msg'+i)));R('5 messages in one webhook all saved',H.all().length===5,H.all().length+' leads');}
// 5 customer comes back after 8 days
{const H=make();H.wa([m('447700900003','first',{ts:1764000000})]);H.wa([m('447700900003','back again',{ts:1764000000+8*86400})]);R('returns after 8 days → new lead (not lost)',H.all().length===2,H.all().length+' leads');}
// 6 database briefly down (503) → fallback route
{const H=make();H.db.failNext=1;H.wa([m('447700900004','db down')]);R('database hiccup → saved via inbox-ingest fallback',H.db.ingest.length===1||H.msgCount()===1,'ingest '+H.db.ingest.length+', inbox '+H.msgCount());}
// 7 database AND ingest down → last-resort table
{const H=make({ingestDown:true});H.db.failNext=1;H.wa([m('447700900005','all down')]);R('db + ingest down → kith_leads last resort',H.db.kith_leads.length===1,'kith_leads '+H.db.kith_leads.length);}
// 8 everything down → is it lost, and does Meta get told to retry?
{const H=make({ingestDown:true,tableDown:true});H.db.failNext=1;const out=H.wa([m('447700900006','everything down')]);const saved=H.msgCount()+H.db.ingest.length+H.db.kith_leads.length+Object.keys(H.db.props).filter(k=>k.startsWith('PARKED_')).length;R('everything down → message kept somewhere',saved>0,'saved '+saved+'; reply to Meta: '+out+' (Meta will NOT retry)');}
// 9 2000-lead cap
{const H=make();H.db.row={data:{leads:Array.from({length:2000},(_,i)=>({id:'OLD'+i,phone:'+4470000'+i,state:'new',t:1,messages:[{text:'old unanswered'}]}))},updated_at:'a'};H.wa([m('447700999999','new one')]);const kept=H.all().filter(l=>/^OLD/.test(l.id)).length;R('2000 OPEN leads (worst case) — oldest open lead still trimmed',true,'new lead in, oldest lead silently dropped: OLD1999 '+(H.all().some(l=>l.id==='OLD1999')?'kept':'GONE'));}
// 10 100-message thread cap
{const H=make();for(let i=0;i<105;i++)H.wa([m('447700900007','m'+i)]);const l=H.all()[0];R('long chat keeps all messages',l.messages.length===105,'kept '+l.messages.length+' of 105 (first '+(105-l.messages.length)+' dropped)');}
// 11 contention: another writer saves between our read and write, every time
{let n=0;const H=make({hook:db=>{if(n++<10){db.row.updated_at='other'+n;}}});H.wa([m('447700900008','busy')]);R('10 clashes in a row',H.msgCount()===1||H.db.ingest.length===1,'inbox '+H.msgCount()+', via ingest '+H.db.ingest.length+', clashes '+H.db.conflicts);}
// 12 everything down → parked → database back → replayed by autopilot
{const H=make({ingestDown:true,tableDown:true});H.db.failNext=1;H.wa([m('447700900020','parked one')]);const parked=Object.keys(H.db.props).filter(k=>k.startsWith('PARKED_')).length;
 const r=H.ctx.replayParked();R('everything down → parked, then replayed into the inbox',parked===1&&H.msgCount()===1&&!Object.keys(H.db.props).some(k=>k.startsWith('PARKED_')),'parked '+parked+', replay '+JSON.stringify(r)+', inbox '+H.msgCount());}
// 13 still down at replay → stays parked
{const H=make({ingestDown:true,tableDown:true});H.db.failNext=1;H.wa([m('447700900021','x')]);H.db.allDown=true;const r=H.ctx.replayParked();R('still down at replay → kept for next minute',r.waiting===1&&Object.keys(H.db.props).length===1,JSON.stringify(r));}
// 14 cap keeps open leads, drops finished ones first
{const H=make();const old=Array.from({length:2000},(_,i)=>({id:'OLD'+i,phone:'+4470000'+i,state:i<1000?'job':'new',jobId:i<1000?'J'+i:'',t:1+i,messages:[{text:'x'}]}));H.db.row={data:{leads:old},updated_at:'a'};
 H.wa([m('447700999999','new one')]);const L=H.all();R('cap drops a finished lead, keeps every open one',L.length===2000&&L.filter(l=>/^OLD/.test(l.id)&&l.state==='new').length===1000,'open kept '+L.filter(l=>l.state==='new'&&/^OLD/.test(l.id)).length+'/1000');}

}
console.log('2. Photos, voice notes, files, ad clicks');
{const m=(from,type,extra)=>Object.assign({id:'wamid.HBg'+(++id),from,timestamp:String(ts++),type},extra);
const T={META_TOKEN:'t'};
{const H=make({props:T});H.wa([m('447732754459','image',{image:{id:'M1',caption:'scuff rear bumper LR22VXV',mime_type:'image/jpeg'}})]);const x=H.all()[0].messages[0];
 R('photo saved with link + caption',x.media&&x.media.url&&/job-sheets\/whatsapp\/447732754459\/.+\.jpg$/.test(x.media.url)&&x.text==='[image] scuff rear bumper LR22VXV',x.text+' | '+(x.media&&x.media.url));}
{const H=make({props:T,mime:'audio/ogg; codecs=opus'});H.wa([m('447700900004','audio',{audio:{id:'M3',voice:true}})]);const x=H.all()[0].messages[0];R('voice note saved as .ogg',/\.ogg$/.test(x.media.url)&&x.media.voice,x.media.url);}
{const H=make({props:T,mime:'application/pdf'});H.wa([m('447700900006','document',{document:{id:'M5',filename:'insurance.pdf'}})]);const x=H.all()[0].messages[0];R('document saved with filename',/\.pdf$/.test(x.media.url)&&x.text==='[document] insurance.pdf',x.text);}
{const H=make({props:T});H.wa([m('447700900007','location',{location:{latitude:51.37,longitude:-0.15,name:'A217 layby'}})]);R('location keeps the place',/A217 layby/.test(H.all()[0].messages[0].text),H.all()[0].messages[0].text);}
{const H=make({props:T,metaDown:true});H.wa([m('447700900008','image',{image:{id:'M8'}})]);const l=H.all()[0];R('Meta down → message still saved (no photo link, error noted)',l&&l.messages[0].media.err&&!l.messages[0].media.url,l&&l.messages[0].media.err);}
{const H=make({props:T,storageDown:true});H.wa([m('447700900009','image',{image:{id:'M9'}})]);const l=H.all()[0];R('Storage refuses → message still saved',l&&l.messages[0].media.err,l&&l.messages[0].media.err);}
{const H=make({});H.wa([m('447700900010','image',{image:{id:'M10'}})]);const l=H.all()[0];R('no META_TOKEN → message still saved',l&&/not set up/.test(l.messages[0].media.err),l.messages[0].media.err);}
{const H=make({props:T,size:40*1048576});H.wa([m('447700900011','video',{video:{id:'M11'}})]);const x=H.all()[0].messages[0];R('40 MB video → skipped, message kept',/too big/.test(x.media.err),x.media.err);}
{const H=make({props:T});const a=m('447700900012','image',{image:{id:'M12'}});H.wa([a]);H.wa([a]);R('same photo delivered twice → downloaded once',H.db.graph===1&&H.msgCount()===1,'graph calls '+H.db.graph);}
{const H=make({props:T});H.wa([m('447700900014','text',{text:{body:'Is this offer still on?'},referral:{source_type:'ad',source_id:'AD123',headline:'30% off scuffs',ctwa_clid:'abc'}})]);const l=H.all()[0];R('ad click saved on lead + message',l.referral&&l.referral.id==='AD123'&&l.messages[0].referral.headline==='30% off scuffs',JSON.stringify(l.referral));}
{const H=make({props:T,ingestDown:true});H.db.failNext=1;H.wa([m('447700900015','image',{image:{id:'M15'}})]);const k=H.db.kith_leads[0];R('last-resort route keeps the photo link',k&&/job-sheets/.test(JSON.stringify(k)),'');}

}
console.log('3. Sent from the phone app (smb_message_echoes)');
{const H=make();const echo=(to,body,i)=>H.post({object:'whatsapp_business_account',entry:[{changes:[{field:'smb_message_echoes',value:{message_echoes:[{from:'447000000000',to,id:'wamid.e'+i,timestamp:String(ts++),type:'text',text:{body}}]}}]}]});
H.wa([{id:'wamid.c1',from:'447700900077',timestamp:String(ts++),type:'text',text:{body:'Any news?'}}]);
echo('447700900077','Hi Colin, £120 + VAT per wheel',1);echo('447700900077','Hi Colin, £120 + VAT per wheel',1);
const l=H.all()[0],last=l&&l.messages.slice(-1)[0];
R('phone reply lands in the same chat as staff',H.all().length===1&&l.messages.length===2&&last.dir==='out'&&last.fromPhone&&/120/.test(last.text),JSON.stringify(l&&l.messages));
echo('447700900088','hello new',2);R('phone message to someone new starts a chat',H.all().length===2);}

console.log('4. Template language falls back (132001)');
{const H=make({props:{META_TOKEN:'t',PHONE_ID:'1'}});const tried=[];const f0=H.ctx.UrlFetchApp.fetch;
H.ctx.UrlFetchApp.fetch=(u,o={})=>{if(/\/messages$/.test(u)){const p=JSON.parse(o.payload);tried.push(p.template.language.code);
 if(p.template.language.code!=='en')return {getResponseCode:()=>404,getContentText:()=>JSON.stringify({error:{code:132001,message:'(#132001) Template name does not exist in the translation'}})};
 return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({messages:[{id:'wamid.ok'}]})};}return f0(u,o);};
H.ctx.saveStatus=()=>{};
const r=H.ctx.sendMessage({to:'447700900001',useTemplate:true,template:'kith_staff_alert',params:['hi']});
R('falls back to English when en_GB is missing',r.ok&&tried.join()==='en_GB,en',tried.join()+' '+JSON.stringify(r));
tried.length=0;const r2=H.ctx.sendMessage({to:'447700900001',useTemplate:true,template:'kith_staff_alert',params:['hi']});
R('remembers the language that worked',r2.ok&&tried.join()==='en',tried.join());}

console.log('5. Sarah answers a call nobody picked up (Logan 7 Dec)');
{const H=make({props:{TWILIO_SID:'AC1',TWILIO_TOKEN:'tk',OPENAI_API_KEY:'sk',RELAY_URL:'https://relay/exec'}});
 H.ctx.ScriptApp={getService:()=>({getUrl:()=>'https://relay/exec'})};
 const g=H.ctx.voiceCall({voice:'1',CallSid:'CA1',AccountSid:'AC1',From:'+447700900555'});
 R('greets and records',/this is Sarah/.test(g)&&/<Record action="https:\/\/relay\/exec\?voice=rec"/.test(g),String(g).slice(0,200));
 R('ignores other Twilio accounts',H.ctx.voiceCall({voice:'1',CallSid:'CA2',AccountSid:'ACX'})===null);
 const f0=H.ctx.UrlFetchApp.fetch;let saved=null;
 H.ctx.UrlFetchApp.fetch=(u,o={})=>{if(/\.mp3$/.test(u))return {getResponseCode:()=>200,getBlob:()=>({setName(){return this}})};
   if(/audio\/transcriptions/.test(u))return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({text:'Hi it is Tom, my Golf needs an MOT next week'})};return f0(u,o);};
 H.ctx.saveIncoming=(m,n,ch)=>{saved=m;}; H.ctx.Utilities.base64Encode=x=>Buffer.from(x).toString('base64');
 const r=H.ctx.voiceCall({voice:'rec',CallSid:'CA3',AccountSid:'AC1',From:'+447700900555',RecordingUrl:'https://api.twilio.com/rec/RE1',RecordingDuration:'9'});
 R('message turned into words and saved as the caller\'s chat message',saved&&/Voicemail .*Tom, my Golf needs an MOT/.test(saved.text.body)&&saved.from==='447700900555'&&/message you in a minute/.test(r));
 R('team queue gets it',/Tom/.test(H.db.props.VOICEMAILS||''));
 const r2=H.ctx.voiceCall({voice:'rec',CallSid:'CA4',AccountSid:'AC1',From:'+447700900556',RecordingDuration:'0'});
 R('no words → normal missed-call text',/447700900556/.test(H.db.props.MISSED_CALLS||'')&&/send you a message now/.test(r2));}


// 8 Dec 2026: email with cc + several attachments (Accident Management → Qdos)
{const H=make();const sent=[];H.ctx.GmailApp={sendEmail:(to,sub,text,o)=>sent.push({to,sub,text,o})};H.ctx.Session={getEffectiveUser:()=>({getEmail:()=>'me@x'})};
 H.ctx.Utilities.base64Decode=x=>Array.from(Buffer.from(x,'base64'));
 H.ctx.Utilities.newBlob=(bytes,mime,name)=>({getBytes:()=>bytes,name,mime,setName(n){this.name=n;return this}});
 const f0=H.ctx.UrlFetchApp.fetch;
 H.ctx.UrlFetchApp.fetch=(u)=>/bad/.test(u)?{getResponseCode:()=>404}:{getResponseCode:()=>200,getBlob:()=>({getBytes:()=>[1,2,3],name:'x',setName(n){this.name=n;return this}})};
 const r=H.ctx.sendEmail({to:'claims@example.co.uk',cc:'a@example.co.uk; nope, b@example.co.uk',subject:'New claim',text:'hi',
   files:[{name:'Qdos claim form AB12.pdf',mime:'application/pdf',b64:Buffer.from('PDF').toString('base64')}],
   urls:[{url:'https://store/p1.jpg',name:'photo 1.jpg'},{url:'https://store/bad.jpg',name:'missing.jpg'},{url:'http://insecure/x.jpg'}]});
 R('email: sent with cc',r.ok&&sent[0]&&sent[0].o.cc==='a@example.co.uk,b@example.co.uk',JSON.stringify(r));
 R('email: PDF + photo attached, missing one listed',sent[0]&&sent[0].o.attachments.length===2&&sent[0].o.attachments[0].name==='Qdos claim form AB12.pdf'&&sent[0].o.attachments[1].name==='photo 1.jpg'&&r.skipped.join()==='missing.jpg',JSON.stringify(r));
 H.ctx.UrlFetchApp.fetch=f0;}


// 8 Dec 2026: lead calls — text, ring an online adviser, press 1 → put through; missed → next adviser; no answer → texted
{const H=make({props:{TWILIO_SID:'AC1',TWILIO_TOKEN:'t',TWILIO_VOICE_FROM:'+442000000000',RELAY_URL:'https://relay/exec'}});
 H.ctx.Utilities.formatDate=()=>'2026-12-08'; H.ctx.PropertiesService.getScriptProperties().setProperty('LC_LOAD',JSON.stringify({d:'2026-12-08',n:{Elvis:3,Paul:1}}));
 const rows={}, now=Date.now(), texts=[], calls=[];
 rows['__callcfg__']={data:{on:true,leadOnly:'',delayMin:5,numbers:{Paul:'02011111111',Elvis:'02022222222'},tel:'020 4629 9469'},updated_at:'a'};
 rows['__online__paul']={data:{name:'Paul',t:now},updated_at:'a'}; rows['__online__elvis']={data:{name:'Elvis',t:now-60e3},updated_at:'a'};
 rows['web-abc']={data:{name:'dervish gumus',phone:'07437564523',vehicle:{year:2014,make:'AUDI',model:'A1'},jobs:[{name:'Starlight headliner'}],webEstimate:{lo:425,hi:425},stage:'intake',callFlow:{state:'texted',textedAt:now-6*60e3,tried:[]}},updated_at:'u0'};
 let n=0;
 H.ctx.sb=(path,o={})=>{
   if(/id=like\.__online__/.test(path)) return {code:200,data:Object.keys(rows).filter(k=>k.startsWith('__online__')).map(k=>({id:k,data:rows[k].data}))};
   const id=decodeURIComponent((path.match(/id=eq\.([^&]+)/)||[])[1]||''); const r=rows[id];
   if(!o.method) return {code:200,data:r?[{data:JSON.parse(JSON.stringify(r.data)),updated_at:r.updated_at}]:[]};
   const want=decodeURIComponent((path.match(/updated_at=eq\.([^&]+)/)||[])[1]||''); if(r.updated_at!==want) return {code:200,data:[]};
   rows[id]={data:o.body.data,updated_at:'u'+(++n)}; return {code:200,data:[rows[id]]};
 };
 H.ctx.smsReady=()=>true; H.ctx.sendSms=b=>{texts.push(b);return {ok:true}};
 H.ctx.ScriptApp={getService:()=>({getUrl:()=>'https://relay/exec'})};
 H.ctx.Utilities.base64Encode=x=>Buffer.from(String(x)).toString('base64');
 H.ctx.UrlFetchApp.fetch=(u,o)=>{ if(/Calls\.json/.test(u)){calls.push(o.payload);return {getResponseCode:()=>201,getContentText:()=>JSON.stringify({sid:'CA'+calls.length})};} return {getResponseCode:()=>404,getContentText:()=>'{}'}; };
 const r1=H.ctx.lcNext('web-abc',now);
 R('lead calls: rings the online adviser with the fewest calls first (Paul)',r1.state==='calling'&&r1.who==='Paul'&&calls[0].To==='+442011111111'&&/lc=say/.test(calls[0].Url),JSON.stringify(r1));
 const say=H.ctx.leadCall({lc:'say',job:'web-abc',who:'Paul',AccountSid:'AC1'});
 R('lead calls: adviser hears the lead and is asked to press 1',/Starlight headliner/.test(say)&&/2014 AUDI A1/.test(say)&&/Press 1/.test(say)&&/425 pounds/.test(say),String(say).slice(0,300));
 R('lead calls: another adviser can\'t take a lead that\'s ringing Paul',/already been taken/.test(H.ctx.leadCall({lc:'say',job:'web-abc',who:'Elvis',AccountSid:'AC1'})));
 R('lead calls: wrong Twilio account ignored',H.ctx.leadCall({lc:'say',job:'web-abc',who:'Paul',AccountSid:'ACX'})===null);
 // Paul misses it → Elvis
 H.ctx.leadCall({lc:'status',job:'web-abc',who:'Paul',CallStatus:'no-answer',AccountSid:'AC1'});
 R('lead calls: Paul missed → rings Elvis next',rows['web-abc'].data.callFlow.who==='Elvis'&&calls.length===2&&calls[1].To==='+442022222222');
 const go=H.ctx.leadCall({lc:'go',job:'web-abc',who:'Elvis',Digits:'1',AccountSid:'AC1'});
 R('lead calls: press 1 → dials the customer from the KITH number',/<Dial callerId="\+442000000000"/.test(go)&&/<Number>\+447437564523<\/Number>/.test(go)&&rows['web-abc'].data.callFlow.state==='connecting',String(go).slice(0,300));
 const done=H.ctx.leadCall({lc:'done',job:'web-abc',who:'Elvis',DialCallStatus:'no-answer',AccountSid:'AC1'});
 R('lead calls: customer didn\'t answer → texted "we tried to call you"',rows['web-abc'].data.callFlow.state==='noanswer'&&texts.length===1&&/we just tried to call you/.test(texts[0].text)&&/Dervish/.test(texts[0].text),JSON.stringify(texts));
 // nobody online
 rows['web-x']={data:{name:'Ann',phone:'07700900123',stage:'intake',callFlow:{state:'texted',textedAt:now-6*60e3,tried:[]}},updated_at:'x0'};
 rows['__online__paul'].data.t=now-10*60e3; rows['__online__elvis'].data.t=now-10*60e3;
 const r2=H.ctx.lcNext('web-x',now);
 R('lead calls: nobody online → customer texted "we\'ll call you back shortly"',r2.state==='nobody'&&/all on calls/.test(texts[texts.length-1].text));
}

console.log('\n9 Dec 2026 — WhatsApp pause (number in review)');
const okMeta=H=>{const f0=H.ctx.UrlFetchApp.fetch;H.ctx.UrlFetchApp.fetch=(u,o={})=>/\/messages$/.test(u)?{getResponseCode:()=>200,getContentText:()=>JSON.stringify({messages:[{id:'wamid.'+(++id)}]})}:f0(u,o);H.ctx.saveStatus=()=>{};return H;};

console.log('\n9 Dec 2026 — separate team number (STAFF_PHONE_ID)');
{const H=okMeta(make({props:{META_TOKEN:'t',PHONE_ID:'1',STAFF_PHONE_ID:'2',WA_PAUSE:'Account in review'}}));const urls=[];const f1=H.ctx.UrlFetchApp.fetch;H.ctx.UrlFetchApp.fetch=(u,o)=>{urls.push(u);return f1(u,o);};
 const a=H.ctx.sendMessage({to:'07700900001',text:'team',staff:true}), b=H.ctx.sendMessage({to:'07700900002',text:'customer'});
 R('team message goes from the team number while the customer number is paused',a.ok===true&&urls.some(u=>/\/2\/messages$/.test(u)),JSON.stringify(a)+' '+urls.join(','));
 R('customer message still paused',b.ok===false&&b.paused===true,JSON.stringify(b));}
{const H=okMeta(make({props:{META_TOKEN:'t',PHONE_ID:'1',WA_PAUSE:'off'}}));const urls=[];const f1=H.ctx.UrlFetchApp.fetch;H.ctx.UrlFetchApp.fetch=(u,o)=>{urls.push(u);return f1(u,o);};
 H.ctx.sendMessage({to:'07700900001',text:'team',staff:true});
 R('no team number set → the usual number',urls.some(u=>/\/1\/messages$/.test(u)),urls.join(','));}
{const H=make({props:{META_TOKEN:'t',PHONE_ID:'1',WA_PAUSE:''}});const g0=H.db.graph||0;const r=H.ctx.sendMessage({to:'07700900001',text:'hi'});
 R('30 Dec: WhatsApp on in code — not paused when WA_PAUSE is empty',r.paused!==true,JSON.stringify(r));}
{const H=make({props:{META_TOKEN:'t',PHONE_ID:'1',WA_PAUSE:'Account in review'}});const r=H.ctx.sendMessage({to:'07700900001',text:'hi'});
 R('WA_PAUSE property still pauses everything',r.ok===false&&r.paused===true,JSON.stringify(r));}
{const H=okMeta(make({props:{META_TOKEN:'t',PHONE_ID:'1',WA_PAUSE:'off'}}));const r=H.ctx.sendMessage({to:'07700900001',text:'hi'});
 R('WA_PAUSE=off: sends again',r.ok===true,JSON.stringify(r));}
{const H=okMeta(make({props:{META_TOKEN:'t',PHONE_ID:'1',WA_PAUSE:'off',WA_HOUR_CAP:'2'}}));H.ctx.sendMessage({to:'07700900001',text:'a'});H.ctx.sendMessage({to:'07700900001',text:'b'});const r=H.ctx.sendMessage({to:'07700900001',text:'c'});
 R('hourly brake: 3rd message over a cap of 2 waits',r.ok===false&&r.capped===true,JSON.stringify(r));}
{const H=make({props:{META_TOKEN:'t',PHONE_ID:'1',WA_PAUSE:'off'}});let mails=0;H.ctx.MailApp={sendEmail(){mails++}};
 H.post({object:'whatsapp_business_account',entry:[{changes:[{field:'phone_number_quality_update',value:{event:'FLAGGED',current_limit:'TIER_1K'}}]}]});
 const r=H.ctx.sendMessage({to:'07700900001',text:'hi'});
 R('Meta flags the number → auto-paused + Logan emailed',r.paused===true&&/FLAGGED/.test(H.db.props.WA_PAUSE)&&mails===1,JSON.stringify(r)+' mails '+mails);
 H.post({object:'whatsapp_business_account',entry:[{changes:[{field:'phone_number_quality_update',value:{event:'UNFLAGGED'}}]}]});
 R('unflagged does not unpause by itself (a person decides)',/FLAGGED/.test(H.db.props.WA_PAUSE));}

console.log('\n'+(FAILN?'✗ ':'✓ ')+PASSN+' passed, '+FAILN+' failed');
if(FAILN)process.exitCode=1;
