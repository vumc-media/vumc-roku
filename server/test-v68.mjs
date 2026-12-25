import assert from 'node:assert/strict';
import worker, {publicRecording,dynamicVideo,matchCalendar,discoverInputs,getLatestServices,liveResponse,recentWorshipEvents} from './vumc-roku-status-v68.mjs';
const t='3e64f6da8ea1c4efef23ff9122a81e78', c='889e63d8f9e4f664d1dd06ce88eda755', extra='a'.repeat(32);
const timestamp=new Date();
const d=(offset)=>new Date(timestamp.getTime()+offset*60000).toISOString();
const events=[
  {id:'eve',name:'Christmas Eve Candlelight Service',startsAt:d(-90)},
  {id:'blend',name:'Blended Worship',startsAt:d(-300)},
  {id:'regular',name:'Traditional Worship',startsAt:d(-600)}
];
const video=(id,name,liveInput,at,plus={})=>({uid:id,meta:{name},liveInput,created:at,readyToStream:true,status:{state:'ready'},duration:3600,playback:{hls:'https://example.test/'+id+'/manifest/video.m3u8'},...plus});
const christmas=video('eve','Christmas Eve Candlelight Service',extra,d(-95));
const combined=video('blend','VUMC Contemporary Worship',c,d(-302));
const traditional=video('trad','VUMC Traditional Service',t,d(-605));
const forbidden=video('private','Any ordinary title',extra,d(-96),{meta:{name:'Any ordinary title',visibility:'private'}});
const signed=video('signed','Combined Worship',c,d(-50),{requireSignedURLs:true});
const notReady=video('notready','Christmas Eve',extra,d(-20),{readyToStream:false,status:{state:'inprogress'}});
const generic=video('generic','IMG_4581.mp4',null,d(-12));
const unnamed=video('unnamed','',null,d(-11));
const unknownInput=video('unknown','Service video','b'.repeat(32),d(-13));
const old=video('older','Recorded months ago',null,d(-60*24*90));
const titleOnly=video('title-only','Traditional Worship 2020-01-01',null,d(-14));
const expired=video('expired','An expired upload',null,d(-3),{scheduledDeletion:d(-1)});
const taggedTest=video('test','Worship',null,d(-2),{meta:{name:'Worship',test:true}});
const blockedInput=video('blocked','Worship','f'.repeat(32),d(-1));
const manual=video('manual','Special Event','z',d(-10),{meta:{name:'Special Event',rokuPublish:true,serviceName:'Church Anniversary',startAtSeconds:20}});
const optedOut=video('optout','Worship Service',t,d(-8),{meta:{name:'Worship Service',rokuPublish:false}});
const map=new Map([[t,{uid:t,name:'Traditional Worship',key:'traditional'}],[c,{uid:c,name:'Contemporary Worship',key:'contemporary'}],[extra,{uid:extra,name:'Christmas Eve',key:extra}]]);
assert.equal(matchCalendar(Date.parse(christmas.created),events).id,'eve');
assert.equal(matchCalendar(Date.parse(christmas.created),[...events,{id:'another',name:'Other',startsAt:d(-91)}]),null);
map.denied=new Set(['f'.repeat(32)]);
for(const v of [christmas,combined,traditional,manual,generic,unnamed,unknownInput,old,titleOnly]) assert.equal(publicRecording(v,map,matchCalendar(Date.parse(v.created),events)),true,v.uid);
for(const v of [forbidden,signed,notReady,optedOut,expired,taggedTest,blockedInput]) assert.equal(publicRecording(v,map,matchCalendar(Date.parse(v.created),events)),false,v.uid);
assert.equal(dynamicVideo(christmas,map,events[0],{}).title,'Christmas Eve Candlelight Service');
assert.equal(dynamicVideo(combined,map,events[1],{}).title,'Blended Worship');
assert.equal(dynamicVideo(combined,map,events[1],{}).startAtSeconds,0);
assert.equal(dynamicVideo(traditional,map,events[2],{}).startAtSeconds,310);
assert.equal(dynamicVideo(manual,map,null,{}).startAtSeconds,20);
assert.equal(dynamicVideo(manual,map,null,{}).title,'Church Anniversary');
assert.ok(dynamicVideo(christmas,map,events[0],{}).worshipDateDisplay);
assert.equal(dynamicVideo(generic,map,events[0],{}).title,'IMG_4581.mp4');
assert.equal(dynamicVideo(generic,map,events[0],{}).startAtSeconds,0);
assert.equal(dynamicVideo(unnamed,map,null,{}).title,'Worship Service');
assert.equal(dynamicVideo(titleOnly,map,null,{}).serviceKey,'worship');
assert.notEqual(dynamicVideo(titleOnly,map,null,{}).worshipDate,'2020-01-01');
assert.equal(dynamicVideo(titleOnly,map,null,{}).startAtSeconds,0);
assert.equal(dynamicVideo({...generic,meta:{name:'unnamed',serviceDate:'2026-10-01'}},map,null,{}).worshipDate,'2026-10-01');
// Privacy is explicit metadata, not arbitrary video-title words.
assert.equal(publicRecording(video('title-test','Testimony: Practicing Faith',null,d(-1)),map),true);

const originalFetch=globalThis.fetch;
const env={CF_ACCOUNT_ID:'account',CF_API_TOKEN:'secret',WORSHIP_INPUT_IDS:''};
const mockInputs=[{uid:t,enabled:true,meta:{name:'Traditional Worship'}},{uid:c,enabled:true,meta:{name:'Contemporary Worship'}},{uid:extra,enabled:true,meta:{name:'Christmas Eve Candlelight Service'}},{uid:'b'.repeat(32),enabled:true,meta:{name:'Staff Meeting'}},{uid:'f'.repeat(32),enabled:true,meta:{name:'Private rehearsal',rokuPublish:false}}];
let calls=[];
globalThis.fetch=async(url)=>{
  const u=new URL(url);calls.push(u);
  if(u.pathname.endsWith('/calendar/v2/event_instances')) {
    assert.ok(u.searchParams.has('where[starts_at][gte]'));
    assert.ok(u.searchParams.has('where[starts_at][lte]'));
    return Response.json({data:[{id:'242955278',attributes:{name:'Christmas Eve Candlelight Service',starts_at:d(-90)},relationships:{tags:{data:[{id:'244629'}]}}}],links:{}});
  }
  if(u.pathname.endsWith('/live_inputs')) return Response.json({success:true,result:{liveInputs:mockInputs}});
  if(u.pathname.includes('/live_inputs/')) {
    const id=u.pathname.split('/').pop();
    return Response.json({success:true,result:{uid:id,enabled:true,meta:{name:mockInputs.find(x=>x.uid===id)?.meta.name},status:{current:{state:id===extra?'connected':'disconnected'}},playback:{hls:'https://example.test/'+id+'/manifest/video.m3u8'},recording:{requireSignedURLs:false},rtmps:{streamKey:'MUST-NOT-LEAK'}}});
  }
  if(u.pathname.endsWith('/stream')) return Response.json({success:true,result:[traditional,christmas,forbidden,combined,signed,notReady,generic,unnamed,unknownInput,old,titleOnly,expired,taggedTest,blockedInput,manual,optedOut,christmas]});
  throw new Error('Unexpected request: '+url);
};
const tagged=await recentWorshipEvents({...env,PCO_APP_ID:"test",PCO_SECRET:"test"});
assert.equal(tagged[0].name,"Christmas Eve Candlelight Service");
const inputs=await discoverInputs(env);
assert.equal(inputs.size,3);
const latest=await getLatestServices(env,inputs,events,{});
assert.equal(latest.status,'connected');
assert.deepEqual(latest.services.map(r=>r.id),['manual','unnamed','generic','unknown','title-only','eve','blend','trad','older']);
assert.equal(latest.traditional.id,'trad');assert.equal(latest.contemporary.id,'blend');
assert.equal(latest.services[5].title,'Christmas Eve Candlelight Service');
assert.equal(latest.services[5].startAtSeconds,0);
assert.ok(calls.some(u=>u.pathname.endsWith('/stream') && u.searchParams.get('limit')==='1000' && !u.searchParams.has('start') && !u.searchParams.has('name')));
assert.equal(latest.diagnostics.selectionMode,'ready-public-uploads');
const live=await liveResponse(env,inputs,[],{upcomingServices:[]});
assert.equal(live.choices.length,1);assert.equal(live.choices[0].uid,extra);
assert.equal(live.status,'online');assert.ok(!JSON.stringify(live).includes('MUST-NOT-LEAK'));
const liveEndpoint=await (await worker.fetch(new Request('https://example.test/status'),env)).json();
assert.equal(liveEndpoint.version,'v68.0');assert.equal(liveEndpoint.live.choices.length,1);
assert.equal(liveEndpoint.latestServices.services.length,9);
const latestEndpoint=await (await worker.fetch(new Request('https://example.test/latest'),env)).json();
assert.equal(latestEndpoint.latestServices.services.length,9);
assert.equal(latestEndpoint.latestServices.traditional.title,'Traditional Worship');
assert.equal(latestEndpoint.latestServices.contemporary.title,'Contemporary Worship');
assert.ok(!JSON.stringify(latestEndpoint).includes('secret'));
assert.equal((await worker.fetch(new Request('https://example.test/health'),env)).status,200);
assert.equal((await worker.fetch(new Request('https://example.test/not-found'),env)).status,404);
globalThis.fetch=originalFetch;
console.log('PASS: generic and unnamed uploads, non-Sunday and older assets, title-independent selection and dates, privacy flags, signed/not-ready/expired exclusions, per-input opt-out, legacy compatibility, trim, sorting, dedupe, live discovery, endpoint contract.');
