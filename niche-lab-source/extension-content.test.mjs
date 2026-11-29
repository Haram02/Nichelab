import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
await import('./extension/content-core.js');
const core=globalThis.NicheLabContent;
const data={listing:{listing_id:123,title:'Example',favorites:568,shop_sales:4589,published_at:'2024-11-24T00:00:00.000Z'},weekly:{},sales_estimate:{as_of:'2026-11-19T00:00:00Z',inputs:{listing_all_reviews:36,listing_favorites:568},comparisons:{user_formula:{estimate:286},reviews_only:{estimate:144}},days_7:{estimate:4},days_30:{estimate:8}}};
test('all surfaces select the approved comparison, preserve raw data and display arithmetic',()=>{
 const before=JSON.stringify(data);
 for(const method of ['reviews_plus_favorites','reviews_only']){
  const selected=core.selectModel(data,method);assert.equal(selected.lifetime.estimate,method==='reviews_only'?144:286);
 }
 assert.equal(JSON.stringify(data),before);assert.match(core.evidence(data),/36 reviews × 4 \+ 568 favorites ÷ 4 = 286/);
 assert.equal(core.selectModel({sales_estimate:{lifetime:{estimate:9999}}}).lifetime,null);
});
test('search card uses its declared listing identity even when nested links point elsewhere',()=>{
 const card={getAttribute:()=> '123'},outer={getAttribute:()=>null};
 const anchor={href:'https://www.etsy.com/listing/999/other',closest:s=>s==='[data-listing-id]'?card:outer};
 const result=core.cardTarget(anchor,()=> '999');assert.equal(result.card,card);assert.equal(result.id,'123');
 assert.equal(core.matchesListing(data,'999'),false);assert.equal(core.matchesListing(data,'123'),true);
});
test('visible listing review total accepts the item-review section only',()=>{
 const section={textContent:'Reviews for this item 4.9 (1,234 reviews)',parentElement:null};
 const heading={textContent:'Reviews for this item',parentElement:section};
 assert.equal(core.visiblePageReviewCount({querySelector:selector=>selector==='[data-reviews-section-heading]'?heading:null}),1234);
 assert.equal(core.visiblePageReviewCount({querySelector:()=>null}),null);
});
// Run the real content script with a small DOM fixture, not a browser emulator.
async function mount({listing=false,method='reviews_plus_favorites',duplicate=false,pageReviews=[],itemReviewHeading=null,firstReviewHeading=null}={}){
 const roots=[],elements=new Map(),requests=[];let receive,changed,resolveSettings;
 const settings=new Promise(r=>{resolveSettings=r});
 function element(){return{style:{},dataset:{},isConnected:true,append(){},remove(){this.isConnected=false},getAttribute(){return null},closest(){return null},querySelector(){return null},attachShadow(){const button={addEventListener(){}};const root={innerHTML:'',querySelector:()=>button,getElementById:()=>button};roots.push(root);return root}}}
 const card=element();card.getAttribute=()=> '123';const anchor={href:'https://www.etsy.com/listing/123/item',closest:s=>s==='[data-listing-id]'?card:null};
 const nested=element();
 card.contains=node=>node===card||node===nested;
 nested.getAttribute=card.getAttribute;
 const nestedAnchor={...anchor,closest:s=>s==='[data-listing-id]'?nested:null};
 const title={insertAdjacentElement:(where,node)=>elements.set(node.id,node)};
 const document={visibilityState:'visible',body:{},documentElement:{append:node=>elements.set(node.id,node)},createElement:element,getElementById:id=>elements.get(id),querySelector:selector=>selector==='[data-reviews-section-heading]'?itemReviewHeading:selector.includes('listing_page_reviews_container_top')?firstReviewHeading:title,querySelectorAll:selector=>selector.startsWith('script')?pageReviews:duplicate?[nestedAnchor,anchor]:listing?[]:[anchor],addEventListener(){}};
 const chrome={runtime:{id:'test',sendMessage:async m=>{requests.push(m);return{ok:true,data}},onMessage:{addListener:f=>{receive=f}}},storage:{local:{get:()=>settings},onChanged:{addListener:f=>{changed=f}}}};
 const listeners=new Map(),window={addEventListener:(type,listener)=>listeners.set(type,listener),dispatchEvent:event=>{listeners.get(event.type)?.(event)}};
 const context=vm.createContext({document,chrome,window,CustomEvent:class{constructor(type,init){this.type=type;this.detail=init.detail}},location:{href:listing?'https://www.etsy.com/listing/123/item':'https://www.etsy.com/search?q=item'},URL,Date,console,setTimeout,setInterval:()=>{},IntersectionObserver:class{constructor(f){this.f=f}observe(target){this.f([{target,isIntersecting:true}])}unobserve(){}},MutationObserver:class{observe(){}}});
 vm.runInContext(fs.readFileSync('extension/content-core.js','utf8'),context);vm.runInContext(fs.readFileSync('extension/content.js','utf8'),context);
 assert.equal(requests.length,0,'no fetch before preferences load');resolveSettings({automaticMetrics:true,lifetimeMethod:method});await new Promise(setImmediate);
 return{roots,requests,receive,changed,window};
}
test('real search and listing renderers agree after saved preferences load',async()=>{
 for(const method of ['reviews_plus_favorites','reviews_only']){
  const search=await mount({method}),listing=await mount({listing:true,method});
  const expected=method==='reviews_only'?144:286;
  for(const page of [search,listing]){assert.equal(page.requests[0].listing_id,'123');assert.ok(page.roots.some(r=>r.innerHTML.includes(`<strong>${expected}</strong>`)));}
 }
});
test('cross-tab updates change cards and cannot replace another listing',async()=>{
 const page=await mount();const updated=structuredClone(data);updated.sales_estimate.comparisons.user_formula.estimate=300;
 page.receive({type:'NL_METRICS_UPDATED',listing_id:'123',data:updated},{id:'test'},()=>{});assert.ok(page.roots.some(r=>r.innerHTML.includes('<strong>300</strong>')));
 const html=page.roots.map(r=>r.innerHTML).join('');page.receive({type:'NL_METRICS_UPDATED',listing_id:'999',data:updated},{id:'test'},()=>{});assert.equal(page.roots.map(r=>r.innerHTML).join(''),html);
 page.changed({lifetimeMethod:{newValue:'reviews_only'}},'local');assert.ok(page.roots.some(r=>r.innerHTML.includes('<strong>144</strong>')));
});

test('one inline panel per listing and the published date appears in the panel',async()=>{
 for(const listing of [false,true]){
  const page=await mount({listing,duplicate:true});
  assert.equal(page.requests.length,1);
  const panels=page.roots.filter(root=>root.innerHTML.includes('<small>Published date</small>'));
  assert.equal(panels.length,1);
  const date=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(data.listing.published_at));
  assert.ok(panels[0].innerHTML.includes('<strong>'+date+'</strong>'));
 }
});

test('open Etsy listing corrects the server count using the item review header',async()=>{
 const metadata=(id,count)=>({textContent:JSON.stringify({
  '@type':'Product',url:'https://www.etsy.com/listing/'+id,aggregateRating:{reviewCount:count}
 })});
 const pageReviews=[metadata(999,42),metadata(123,82)];
 const itemReviewHeading={textContent:'Reviews for this item',parentElement:{textContent:'Reviews for this item · Item average (82 reviews)'}};
 const listing=await mount({listing:true,pageReviews,itemReviewHeading});
 const listingHTML=listing.roots.map(root=>root.innerHTML).join('');
 assert.match(listingHTML,/82 reviews × 4/);
 assert.match(listingHTML,/<strong>470<\/strong>/);
 assert.match(listingHTML,/Recent estimates are unavailable/);
 const search=await mount({pageReviews});
 assert.match(search.roots.map(root=>root.innerHTML).join(''),/36 reviews × 4/);
});
test('search cards update after their public listing review total is loaded',async()=>{
 const page=await mount();
 page.window.dispatchEvent({type:'niche-lab-public-review-response',detail:{id:'123',count:82}});
 const html=page.roots.map(root=>root.innerHTML).join('');
 assert.match(html,/82 reviews × 4/);
 assert.match(html,/<strong>470<\/strong>/);
});

test('listing with no item reviews never falls back to the shop review total',()=>{
 const el=(textContent,parentElement=null)=>({textContent,parentElement});
 // Item section is empty; its ancestor also holds the shop block "(1,234 reviews)".
 const outer=el('Reviews for this shop 4.9 (1,234 reviews)');
 const itemSection=el('Reviews for this item',outer);
 const heading={textContent:'Reviews for this item',parentElement:itemSection};
 const root={querySelector:s=>s==='[data-reviews-section-heading]'?heading:null};
 assert.equal(core.visiblePageReviewCount(root),null);
 // Two different totals in reach is ambiguous, so no count is returned.
 const mixed=el('Reviews for this item (3 reviews) (1,234 reviews)');
 assert.equal(core.visiblePageReviewCount({querySelector:()=>({...heading,parentElement:mixed})}),null);
 // The genuine item total still works.
 const item=el('Reviews for this item 4.9 (36 reviews)');
 assert.equal(core.visiblePageReviewCount({querySelector:()=>({...heading,parentElement:item})}),36);
});

test('unreviewed item heading suppresses estimates even when metadata and the server report a sales figure',async()=>{
 const pageReviews=[{textContent:JSON.stringify({'@type':'Product',url:'https://www.etsy.com/listing/123',aggregateRating:{reviewCount:9716}})}];
 const listing=await mount({listing:true,pageReviews,firstReviewHeading:{textContent:'Be the first to review this item'}});
 const search=await mount();
 search.window.dispatchEvent({type:'niche-lab-public-review-response',detail:{id:'123',count:0}});
 for(const page of [listing,search]){
  const html=page.roots.map(root=>root.innerHTML).join('');
  assert.match(html,/<small>Est. lifetime sales<\/small><strong>—<\/strong>/);
  assert.match(html,/Etsy shows zero item reviews/);
 }
 const stale=structuredClone(data);
 stale.sales_estimate.inputs.listing_all_reviews=0;
 const selected=core.selectModel(stale);
 assert.equal(selected.lifetime,null);
 assert.equal(selected.days_7,null);
 assert.equal(selected.days_30,null);
});

test('explicit zero item reviews override a positive metadata count and the shop total is absent',async()=>{
 const heading={textContent:'Reviews for this item (0)'};
 heading.parentElement={textContent:'Reviews for this item (0) · Reviews for this shop (4,589 reviews)'};
 const pageReviews=[{textContent:JSON.stringify({
  '@type':'Product',url:'https://www.etsy.com/listing/123',aggregateRating:{reviewCount:100}
 })}];
 const page=await mount({listing:true,pageReviews,itemReviewHeading:heading});
 page.receive({type:'NL_SHOW_PANEL'},{id:'test'},()=>{});
 await new Promise(setImmediate);
 const html=page.roots.map(root=>root.innerHTML).join('');
 assert.match(html,/<small>Est. lifetime sales<\/small><strong>—<\/strong>/);
 assert.match(html,/<small>ESTIMATED LIFETIME SALES<\/small><strong class="unavailable">Insufficient evidence/);
 assert.doesNotMatch(html,/4,589|SHOP TOTAL SALES|Shop sales · total/);
});
