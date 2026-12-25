import assert from 'node:assert/strict';
import worker, {publicRecording,dynamicVideo,matchCalendar,discoverInputs,getLatestServices,liveResponse,recentWorshipEvents} from './vumc-roku-status-v67.mjs';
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
const forbidden=video('private','Christmas Eve Private Rehearsal',extra,d(-96));
const signed=video('signed','Combined Worship',c,d(-50),{requireSignedURLs:true});
const notReady=video('notready','Christmas Eve',extra,d(-20),{readyToStream:false,status:{state:'inprogress'}});
const irrelevant=video('other','Staff meeting','b'.repeat(32),d(-12));
const manual=video('manual','Special Event','z',d(-10),{meta:{name:'Special Event',rokuPublish:true,serviceName:'Church Anniversary',startAtSeconds:20}});
const optedOut=video('optout','Worship Service',t,d(-8),{meta:{name:'Worship Service',rokuPublish:false}});
const map=new Map([[t,{uid:t,name:'Traditional Worship',key:'traditional'}],[c,{uid:c,name:'Contemporary Worship',key:'contemporary'}],[extra,{uid:extra,name:'Christmas Eve',key:extra}]]);
assert.equal(matchCalendar(Date.parse(christmas.created),events).id,'eve');
assert.equal(matchCalendar(Date.parse(christmas.created),[...events,{id:'another',name:'Other',startsAt:d(-91)}]),null);
for(const v of [christmas,combined,traditional,manual]) assert.equal(publicRecording(v,map,matchCalendar(Date.parse(v.created),events)),true,v.uid);
for(const v of [forbidden,signed,notReady,irrelevant,optedOut]) assert.equal(publicRecording(v,map,matchCalendar(Date.parse(v.created),events)),false,v.uid);
assert.equal(dynamicVideo(christmas,map,events[0],{}).title,'Christmas Eve Candlelight Service');
assert.equal(dynamicVideo(combined,map,events[1],{}).title,'Blended Worship');
assert.equal(dynamicVideo(combined,map,events[1],{}).startAtSeconds,0);
assert.equal(dynamicVideo(traditional,map,events[2],{}).startAtSeconds,310);
assert.equal(dynamicVideo(manual,map,null,{}).startAtSeconds,20);
assert.equal(dynamicVideo(manual,map,null,{}).title,'Church Anniversary');
assert.ok(dynamicVideo(christmas,map,events[0],{}).worshipDateDisplay);
const originalFetch=globalThis.fetch;
const env={CF_ACCOUNT_ID:'account',CF_API_TOKEN:'secret',WORSHIP_INPUT_IDS:''};
const mockInputs=[{uid:t,enabled:true,meta:{name:'Traditional Worship'}},{uid:c,enabled:true,meta:{name:'Contemporary Worship'}},{uid:extra,enabled:true,meta:{name:'Christmas Eve Candlelight Service'}},{uid:'b'.repeat(32),enabled:true,meta:{name:'Staff Meeting'}}];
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
  if(u.pathname.endsWith('/stream')) return Response.json({success:true,result:[traditional,christmas,forbidden,combined,signed,notReady,irrelevant,manual,optedOut,christmas]});
  throw new Error('Unexpected request: '+url);
};
const tagged=await recentWorshipEvents({...env,PCO_APP_ID:"test",PCO_SECRET:"test"});
assert.equal(tagged[0].name,"Christmas Eve Candlelight Service");
const inputs=await discoverInputs(env);
assert.equal(inputs.size,3);
const latest=await getLatestServices(env,inputs,events,{});
assert.equal(latest.status,'connected');
assert.deepEqual(latest.services.map(r=>r.id),['manual','eve','blend','trad']);
assert.equal(latest.traditional.id,'trad');assert.equal(latest.contemporary.id,'blend');
assert.equal(latest.services[1].title,'Christmas Eve Candlelight Service');
assert.equal(latest.services[1].startAtSeconds,0);
assert.ok(calls.some(u=>u.pathname.endsWith('/stream') && u.searchParams.get('limit')==='1000'));
const live=await liveResponse(env,inputs,[],{upcomingServices:[]});
assert.equal(live.choices.length,1);assert.equal(live.choices[0].uid,extra);
assert.equal(live.status,'online');assert.ok(!JSON.stringify(live).includes('MUST-NOT-LEAK'));
const liveEndpoint=await (await worker.fetch(new Request('https://example.test/status'),env)).json();
assert.equal(liveEndpoint.version,'v67.0');assert.equal(liveEndpoint.live.choices.length,1);
assert.equal(liveEndpoint.latestServices.services.length,4);
const latestEndpoint=await (await worker.fetch(new Request('https://example.test/latest'),env)).json();
assert.equal(latestEndpoint.latestServices.services.length,4);
assert.equal(latestEndpoint.latestServices.traditional.title,'Traditional Worship');
assert.equal(latestEndpoint.latestServices.contemporary.title,'Contemporary Worship');
assert.ok(!JSON.stringify(latestEndpoint).includes('secret'));
assert.equal((await worker.fetch(new Request('https://example.test/health'),env)).status,200);
assert.equal((await worker.fetch(new Request('https://example.test/not-found'),env)).status,404);
globalThis.fetch=originalFetch;
console.log('PASS: recording selection, special/blended naming, legacy compatibility, trim, readiness, opt-out, sorting, dedupe, live discovery, no credential leakage, endpoint contract.');
