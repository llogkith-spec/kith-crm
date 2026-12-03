// Joseph's message reader against real-world staff phrasings (stress test 2 Dec 2026). node kith-phrases.test.js
let TOTAL_FAIL=0;
{
const fs=require('fs'),vm=require('vm');
const src=fs.readFileSync('./kith-manager.gs','utf8');
const ctx={console,Utilities:{formatDate:()=>'x'},PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})}};
vm.createContext(ctx); 
// autopilot helpers the parser may need
const ap=fs.readFileSync('./kith-autopilot.gs','utf8');
try{vm.runInContext(ap,ctx);}catch(e){}
vm.runInContext(src,ctx);
const J=()=>({id:'J1',reg:'AB12CDE',quote:600,labourCost:280,
 srtLines:[{op:'Front brake pads and discs replacement',book:2,charged:2},{op:'Diagnostic',fixed:true,labour:60},{op:'Oil and filter service',book:1,charged:1}],
 parts:[{name:'FRONT BRAKE PADS SET',price:40,price1:40,chosenSupplier:1},{name:'FRONT BRAKE DISCS PAIR',price:90,price1:90,chosenSupplier:1},{name:'BRAKE GREASE',price:7,price1:7,chosenSupplier:1},{name:'Oil filter',price:8,price1:8,chosenSupplier:1},{name:'Engine oil 5W30',price:30,price1:30,chosenSupplier:1}]});
const K=(p)=>p.acts.map(a=>a.type+(a.i!=null?':'+a.i:'')+(a.x?':'+a.x.kind+a.x.i:'')).concat(p.own.map(o=>'own:'+o.k)).sort().join(',')||(p.miss.length?'MISS':'NONE');
const cases=[
 ['brake grease to £2','setpart:2'],
 ['please amend the pricing of brake grease to £2','setpart:2'],
 ['change brake grease price to 2 pounds','setpart:2'],
 ['brake grease should be £2','setpart:2'],
 ['make the brake grease £2','setpart:2'],
 ['brake grease £2','setpart:2'],
 ['discs to 80','setpart:1'],
 ['brake discs £80','setpart:1'],
 ['pads cost £35','setpart:0'],
 ['brake labour to 120','setlab:0'],
 ['diagnostic to 45','setlab:1'],
 ['diagnostic should be 45','setlab:1'],
 ['oil service labour to 50','setlab:2'],
 ['remove the brake grease','remove:part2'],
 ['On we don’t need parts of brake grease','remove:part2'],
 ['we dont need the brake grease','remove:part2'],
 ['the brake grease isn\'t needed','remove:part2'],
 ['no need for the brake grease','remove:part2'],
 ['take off the brake grease','remove:part2'],
 ['delete brake grease','remove:part2'],
 ['remove diagnostic','remove:labour1'],
 ['no diagnostic','remove:labour1'],
 ['add part wiper blades £12','addpart'],
 ['add wiper blades 12 quid','addpart'],
 ['add wiper blades at £12','addpart'],
 ['add 2 x bulbs £4','bulbfix'],
 ['add 1.5h wheel alignment','addlab'],
 ['add wheel alignment 1.5 hours','addlab'],
 ['add DPF solution','addjob'],
 ['please add DPF solution','addjob'],
 ['can you add a cambelt','addjob'],
 ['brakes 3 hours','hours:0'],
 ['brake pads and discs 3 hours','hours:0'],
 ['change the brakes to 3 hours','hours:0'],
 ['labour rate 60','rate'],
 ['labour rate £65 per hour','rate'],
 ['total 450 inc vat','target'],
 ['make it 450 inc vat','target'],
 ['total 375 + vat','target'],
 ['bring the total to 450','target'],
 ['mileage 84210','own:mileageOut'],
 ['miles 84,210','own:mileageOut'],
 ['po 4471','own:custPO'],
 ['order number ABC123','own:custPO'],
 ['terms 30 days','own:payTerms'],
 ['invoice number to INV-1050','own:invoiceNo'],
 ['Invoice number : KI100001','NONE'],
 ['note: customer collecting Friday','own:invNote'],
 ['remove the brake grease and add part copper grease £3','addpart,remove:part2'],
 ['brake grease to £2 and mileage 5000','own:mileageOut,setpart:2'],
 ['hi joseph, brake grease to £2 please','setpart:2'],
 ['Hi Joseph\n\nbrake grease to £2','setpart:2'],
 ['oil to 25','MISS'],
 ['engine oil £25','setpart:4'],
 ['grease to 2','setpart:2'],
 ['the grease should be 2 pounds','setpart:2'],
];
let fail=0;
for(const [msg,want] of cases){ let got; try{got=K(ctx.mgIjParse(J(),msg));}catch(e){got='ERR '+e.message;}
 const ok=got===want; if(!ok)fail++; console.log((ok?'':'  ✗   ')+JSON.stringify(msg).padEnd(62)+' want '+want.padEnd(22)+' got '+got);}
console.log('\n'+(cases.length-fail)+'/'+cases.length+' right');
TOTAL_FAIL+=(typeof fail!=='undefined'?fail:f);
}
{
const fs=require('fs'),vm=require('vm');const ctx={console};vm.createContext(ctx);
try{vm.runInContext(fs.readFileSync('./kith-autopilot.gs','utf8'),ctx);}catch(e){}
vm.runInContext(fs.readFileSync('./kith-manager.gs','utf8'),ctx);
const J=()=>({id:'J1',reg:'AB12CDE',quote:600,labourCost:280,
 srtLines:[{op:'Front brake pads and discs replacement',book:2,charged:2},{op:'Diagnostic',fixed:true,labour:60},{op:'Oil and filter service',book:1,charged:1}],
 parts:[{name:'FRONT BRAKE PADS SET',price:40,price1:40,chosenSupplier:1},{name:'FRONT BRAKE DISCS PAIR',price:90,price1:90,chosenSupplier:1},{name:'BRAKE GREASE',price:7,price1:7,chosenSupplier:1},{name:'Oil filter',price:8,price1:8,chosenSupplier:1},{name:'Engine oil 5W30',price:30,price1:30,chosenSupplier:1}]});
const K=(p)=>p.acts.map(a=>a.type+(a.i!=null?':'+a.i:'')+(a.x?':'+a.x.kind+a.x.i:'')).concat(p.own.map(o=>'own:'+o.k)).sort().join(',')||(p.miss.length?'MISS':'NONE');
const NOCHANGE=['MISS','NONE'];
const cases=[
 // must NOT change anything
 ['customer paid 450',NOCHANGE],['the brake grease is fine',NOCHANGE],['brakes look ok',NOCHANGE],['thanks joseph',NOCHANGE],
 ['customer says the pads are noisy',NOCHANGE],['called him at 3',NOCHANGE],['parts arrived',NOCHANGE],['collected at 5',NOCHANGE],
 ['he will pay 200 today',NOCHANGE],['ok',NOCHANGE],['done',NOCHANGE],['2 days for the discs',NOCHANGE],
 // must change
 ['oil filter to 6',['setpart:3']],['engine oil to 28',['setpart:4']],['5w30 oil £28',['setpart:4']],
 ['brake disc price 80',['setpart:1']],['discs at £80',['setpart:1']],['diag to 40',['setlab:1']],
 ['diagnostic labour £40',['setlab:1']],['pads to £35 and discs to £80',['setpart:0,setpart:1']],
 ['grease £2.50',['setpart:2']],['brake grease to £2.50 please',['setpart:2']],
 ['total £540 inc vat',['target']],['the whole invoice should be 500',['target']],['make it 500 plus vat',['target']],
 ['remove oil filter',['remove:labour2,remove:part3']],['take the engine oil off',['remove:part4']],
];
let fail=0;for(const [msg,want] of cases){let got;try{got=K(ctx.mgIjParse(J(),msg));}catch(e){got='ERR '+e.message;}
 const ok=want.includes(got);if(!ok)fail++;console.log((ok?'':'  ✗   ')+JSON.stringify(msg).padEnd(46)+' want '+want.join('|').padEnd(22)+' got '+got);}
console.log('\n'+(cases.length-fail)+'/'+cases.length+' right');
TOTAL_FAIL+=(typeof fail!=='undefined'?fail:f);
}
{
const fs=require('fs'),vm=require('vm');const ctx={console};vm.createContext(ctx);
try{vm.runInContext(fs.readFileSync('./kith-autopilot.gs','utf8'),ctx);}catch(e){}
vm.runInContext(fs.readFileSync('./kith-manager.gs','utf8'),ctx);
const jobs=[{id:'J100001',reg:'AB12CDE',name:'Tariq Khan',stage:'accounts'},{id:'J100002',reg:'AB12CDE',name:'Tariq Khan',stage:'booked'},
 {id:'J100003',reg:'XY69ZZZ',name:'Mrs Okafor',stage:'signoff'},{id:'J100004',reg:'LM70ABC',name:'Hill Motors',stage:'accounts',invoiceNo:'INV-1050'},
 {id:'JF1ABCDEF',reg:'QQ11QQQ',name:'Bill Smith',stage:'accounts'},{id:'J100006',reg:'RT15RTY',name:'Sam',stage:'checkin'}];
const R={jobs,jobNos:{J100001:1985,J100002:1986,J100003:2001,J100004:2002,JF1ABCDEF:1500,J100006:1501}};
const ids=a=>a.map(j=>j.id).sort().join(',')||'-';
const T=[
 ['KC-1985 done','J100001',x=>ids(ctx.mgKcJobs(R,x))],['kc 1985 done','J100001',x=>ids(ctx.mgKcJobs(R,x))],['KC -1985 please amend','J100001',x=>ids(ctx.mgKcJobs(R,x))],
 ['kc1500 mileage 5','JF1ABCDEF',x=>ids(ctx.mgKcJobs(R,x))],
 ['INV-1050 paid?','J100004',x=>ids(ctx.mgKcJobs(R,x))],['inv1050','J100004',x=>ids(ctx.mgKcJobs(R,x))],['KI100003 total 300','J100003',x=>ids(ctx.mgKcJobs(R,x))],['K1100003 total 300','J100003',x=>ids(ctx.mgKcJobs(R,x))],
 ['the 1985 one','-',x=>ids(ctx.mgKcJobs(R,x))],['call 07700 900123','-',x=>ids(ctx.mgKcJobs(R,x))],['£1985 total','-',x=>ids(ctx.mgKcJobs(R,x))],
 ['tariq job is done','J100001,J100002',x=>ids(ctx.mgNameJobs(R,x))],["Tariq's car",'J100001,J100002',x=>ids(ctx.mgNameJobs(R,x))],
 ['mrs okafor called','J100003',x=>ids(ctx.mgNameJobs(R,x))],['hill motors paid','J100004',x=>ids(ctx.mgNameJobs(R,x))],
 ['I will chase it','-',x=>ids(ctx.mgNameJobs(R,x))],['bill is wrong','-',x=>ids(ctx.mgNameJobs(R,x))],['sam is done','J100006',x=>ids(ctx.mgNameJobs(R,x))],
 ['the khan job','J100001,J100002',x=>ids(ctx.mgNameJobs(R,x))],
 ['all gone','ans',x=>ctx.ciIsAnswer(x)?'ans':'no'],['A C here, rest gone','ans',x=>ctx.ciIsAnswer(x)?'ans':'no'],['B lost','ans',x=>ctx.ciIsAnswer(x)?'ans':'no'],
 ['all of them are still here','ans',x=>ctx.ciIsAnswer(x)?'ans':'no'],['a and b gone, c here','ans',x=>ctx.ciIsAnswer(x)?'ans':'no'],
 ['Job is done and complete','no',x=>ctx.ciIsAnswer(x)?'ans':'no'],['KC-1985 done','no',x=>ctx.ciIsAnswer(x)?'ans':'no'],['done','no',x=>ctx.ciIsAnswer(x)?'ans':'no'],
 ['ok','no',x=>ctx.ciIsAnswer(x)?'ans':'no'],['yes','no',x=>ctx.ciIsAnswer(x)?'ans':'no'],['gone','ans',x=>ctx.ciIsAnswer(x)?'ans':'no'],
];
let f=0;for(const [m,w,fn] of T){let g;try{g=fn(m);}catch(e){g='ERR '+e.message;}const ok=g===w;if(!ok)f++;console.log((ok?'':'  ✗   ')+JSON.stringify(m).padEnd(34)+' want '+w.padEnd(18)+' got '+g);}
console.log('\n'+(T.length-f)+'/'+T.length+' right');
TOTAL_FAIL+=(typeof fail!=='undefined'?fail:f);
}
process.exit(TOTAL_FAIL?1:0);
