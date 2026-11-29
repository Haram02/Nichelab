import test from 'node:test';import assert from 'node:assert/strict';
import {buildSalesEstimate,getSalesEstimate,salesRoute,evaluateSalesModel} from './sales-model.js';
import {syntheticRows} from './scripts/evaluate-sales-model.mjs';
import {normalize} from './dist/server/index.js';
const input={listing_favorites:0,shop_sales:1000,shop_all_reviews:200,listing_all_reviews:40,listing_reviews_7d:2,listing_reviews_30d:10,listing_age_days:300};
test('explicit review multiplier returns documented heuristic scenarios',()=>{const m=buildSalesEstimate(input);assert.equal(m.review_rate,.25);assert.equal(m.lifetime.estimate,160);assert.equal(m.days_7.estimate,8);assert.equal(m.days_30.estimate,40);assert.equal(m.days_30.scenario_low,20);assert.equal(m.days_30.scenario_high,80);assert.equal(m.validation_status,'not_validated_against_real_orders');assert.equal(m.time_basis,'review_publication_dates')});
test('zero recent reviews produce unknown sales, never measured zero',()=>{const m=buildSalesEstimate({...input,listing_reviews_7d:0});assert.equal(m.days_7.estimate,null);assert.match(m.days_7.reason,/unknown, not zero/);assert.equal(m.days_30.estimate,40);assert.equal(buildSalesEstimate({...input,listing_all_reviews:0,listing_reviews_30d:0,listing_reviews_7d:0}).lifetime.estimate,null)});
test('small shops remain usable while inconsistent listing windows are suppressed',()=>{assert.equal(buildSalesEstimate({...input,shop_sales:50,shop_all_reviews:10}).status,'experimental');assert.equal(buildSalesEstimate({...input,listing_reviews_7d:11}).status,'inconsistent_inputs');assert.equal(buildSalesEstimate({...input,shop_all_reviews:1001}).status,'experimental');assert.equal(buildSalesEstimate({...input,listing_all_reviews:undefined}).lifetime.estimate,null)});
test('all scenario estimates are ordered, bounded by shop sales and monotonic by window',()=>{for(const p of [.02,.1,.5,.9])for(const r of [1,5,20]){const m=buildSalesEstimate({listing_favorites:0,shop_sales:10000,shop_all_reviews:Math.round(10000*p),listing_all_reviews:r,listing_reviews_30d:r,listing_reviews_7d:1});for(const period of [m.lifetime,m.days_7,m.days_30]){assert.ok(period.scenario_low<=period.estimate);assert.ok(period.estimate<=period.scenario_high);assert.ok(period.scenario_high<=10000)}assert.ok(m.days_7.estimate<=m.days_30.estimate);assert.ok(m.days_30.estimate<=m.lifetime.estimate)}});
test('fresh listings do not get an extrapolated monthly forecast or artificial trend',()=>{const m=buildSalesEstimate({...input,listing_age_days:3,listing_reviews_7d:10,listing_reviews_30d:10});assert.equal(m.days_7.estimate,40);assert.equal(m.days_30.estimate,40);assert.equal(m.review_activity_trend,null)});
test('review source uses all accessible shop reviews, never the Shop past-year field',async()=>{const paths=[];const now=Date.UTC(2026,10,15,12),cutoff=Math.floor(now/900000)*900;const client={get:async path=>{paths.push(path);const count=path.startsWith('shops/')?200:path.includes('min_created='+String(cutoff-7*86400))?2:path.includes('min_created=')?10:40;return{count,results:[{listing_id:1}]}}};const m=await getSalesEstimate({listing:{listing_id:1,original_creation_timestamp:now/1000-365*86400},shop:{shop_id:2,transaction_sold_count:1000,review_count:999999},client,now});assert.equal(m.inputs.shop_all_reviews,200);assert.equal(m.days_30.estimate,40);assert.equal(paths.length,4);assert.match(paths[0],/^listings\/1\/reviews\?/)});
test('API failures stay unavailable rather than invoking an arbitrary fallback',async()=>{const m=await getSalesEstimate({listing:{listing_id:1},shop:{shop_id:2,transaction_sold_count:1000},client:{get:async()=>{throw Error('HTTP 403')}}});assert.equal(m.status,'source_unavailable');assert.equal(m.lifetime.estimate,null);assert.match(m.reason,/403/)});
test('date filtering is checked against returned review timestamps',async()=>{const now=Date.UTC(2026,10,15);const m=await getSalesEstimate({listing:{listing_id:1},shop:{shop_id:2,transaction_sold_count:1000},client:{get:async()=>({count:100,results:[{create_timestamp:now/1000+86400}]})},now});assert.equal(m.status,'source_unavailable');assert.equal(m.lifetime.estimate,null)});
test('route validates identifiers and returns estimates separately from confirmed sales',async()=>{let calls=0;const client={get:async path=>{calls++;if(path==='listings/1')return{listing_id:1,shop_id:2,num_favorers:0};if(path==='shops/2')return{shop_id:2,transaction_sold_count:1000};return{count:path.startsWith('shops/')?200:10,results:[{listing_id:1}]}}};let r=await salesRoute(new Request('https://site/api/research/sales?id=bad'),{},client,normalize);assert.equal(r.status,400);assert.equal(calls,0);r=await salesRoute(new Request('https://site/api/research/sales?id=1'),{},client,normalize);const d=await r.json();assert.equal(d.sales_estimate.lifetime.estimate,40);assert.equal(d.exact_total_sales,null);assert.equal(d.exact_weekly_sales,null);assert.equal(d.exact_monthly_sales,null)});
test('evaluation reports real errors on supplied aggregate truth',()=>{const report=evaluateSalesModel([{...input,actual_lifetime_sales:100,actual_7d_sales:20,actual_30d_sales:40}]);assert.equal(report.metrics.lifetime.mae,60);assert.equal(report.metrics.lifetime.wape,.6);assert.equal(report.metrics.days_7.mae,12);assert.equal(report.metrics.days_30.mae,0)});
test('simulated review thinning works under its assumption and fails under product-specific review bias',()=>{const good=evaluateSalesModel(syntheticRows()),biased=evaluateSalesModel(syntheticRows({listingReviewRate:.05}));assert.ok(good.metrics.lifetime.wape<.15);assert.ok(biased.metrics.lifetime.wape>.5);assert.ok(good.metrics.days_30.evaluated_rows>100)});

test('screenshot regression removes inflated shop-ratio default and exposes user formula',()=>{const m=buildSalesEstimate({shop_sales:882,shop_all_reviews:45,listing_all_reviews:22,listing_reviews_7d:3,listing_reviews_30d:7,listing_favorites:349});assert.equal(m.lifetime.estimate,175);assert.equal(m.days_7.estimate,12);assert.equal(m.days_30.estimate,28);assert.equal(m.comparisons.legacy_shop_ratio.estimate,431);assert.equal(m.comparisons.legacy_shop_ratio.active,false);assert.equal(m.comparisons.user_formula.uncapped_estimate,175.25);assert.equal(m.comparisons.user_formula.estimate,175);assert.equal(m.comparisons.user_formula.favorite_component,87.25);assert.equal(m.active_method,'reviews_plus_favorites')});
test('shop review ratio cannot alter active estimate and favorites alone cannot invent sales',()=>{for(const n of [1,10,100,200,undefined])assert.equal(buildSalesEstimate({...input,shop_all_reviews:n}).lifetime.estimate,160);assert.equal(buildSalesEstimate({...input,shop_sales:undefined,shop_all_reviews:undefined}).lifetime.estimate,160);assert.equal(buildSalesEstimate({...input,listing_all_reviews:0,listing_reviews_7d:0,listing_reviews_30d:0,listing_favorites:10000}).lifetime.estimate,null);assert.equal(buildSalesEstimate({...input,listing_favorites:undefined}).lifetime.estimate,null)});
test('known shop totals cap both lifetime alternatives and mark thin evidence',()=>{const m=buildSalesEstimate({...input,shop_sales:45,listing_favorites:1000});assert.equal(m.lifetime.estimate,45);assert.equal(m.comparisons.user_formula.estimate,45);assert.equal(m.lifetime.capped_by_shop_total,true);assert.equal(m.days_7.status,'thin_review_evidence')});
test('optional shop diagnostic failure does not suppress listing-review baseline',async()=>{const m=await getSalesEstimate({listing:{listing_id:1,num_favorers:349},shop:{shop_id:2,transaction_sold_count:882},client:{get:async p=>{if(p.startsWith('shops/'))throw Error('403');return{count:22,results:[{listing_id:1}]}}}});assert.equal(m.lifetime.estimate,175);assert.equal(m.comparisons.user_formula.uncapped_estimate,175.25);assert.match(m.diagnostic_warning,/403/)});

test('approved favorite formula is the default and review-only remains selectable',()=>{const m=buildSalesEstimate({...input,listing_all_reviews:36,listing_favorites:568});assert.equal(m.lifetime.estimate,286);assert.equal(m.comparisons.reviews_only.estimate,144);assert.equal(m.days_30.estimate,40);assert.equal(m.active_method,'reviews_plus_favorites');const own=buildSalesEstimate({...input,listing_all_reviews:1,listing_reviews_7d:0,listing_reviews_30d:0,listing_favorites:10});assert.equal(own.lifetime.estimate,7)});

test('public item totals correct API undercounts, including a false zero',async()=>{
 for(const [id,visible,api] of [[1668784977,82,8],[806911999,42,0]]){
  const html='<script type="application/ld+json">'+JSON.stringify({
   '@type':'Product',url:'https://www.etsy.com/listing/'+id,aggregateRating:{reviewCount:visible}
  })+'</script><h2 data-reviews-section-heading>Reviews for this item</h2>Item average ('+visible+' reviews)';
  const m=await getSalesEstimate({listing:{listing_id:id,num_favorers:0},client:{
   getPublicListingHTML:async()=>html,get:async()=>({count:api,results:api?[{listing_id:id}]:[]})
  }});
  assert.equal(m.inputs.listing_all_reviews,visible);
  assert.equal(m.lifetime.estimate,visible*4);
  assert.equal(m.days_7.estimate,null);
  assert.equal(m.days_30.estimate,null);
  assert.match(m.reason,/totals differ/);
 }
});

test('other listing metadata cannot override the API, and matching counts retain recent estimates',async()=>{
 for(const pageID of [1,2]){
  const html='<script type="application/ld+json">'+JSON.stringify({
   '@type':'Product',url:'https://www.etsy.com/listing/'+pageID,aggregateRating:{reviewCount:10}
  })+'</script><h2 data-reviews-section-heading>Reviews for this item</h2>Item average (10 reviews)';
  const model=await getSalesEstimate({listing:{listing_id:1,num_favorers:0},client:{
   getPublicListingHTML:async()=>html,get:async path=>({count:path.includes('min_created=')?2:10,results:[{listing_id:1}]})
  }});
  assert.equal(model.lifetime.estimate,40);
  assert.equal(model.days_7.estimate,8);
  assert.match(model.source,pageID===1?/public listing page for lifetime/:/public listing total unverified/);
 }
});

test('a positive count backed by shop or unscoped reviews cannot yield listing sales',async()=>{
 for(const results of [[{listing_id:2}],[{}],[]]){
  const model=await getSalesEstimate({
   listing:{listing_id:1,num_favorers:900},shop:{shop_id:3,transaction_sold_count:500},
   client:{get:async()=>({count:400,results})}
  });
  assert.equal(model.lifetime.estimate,null);
  assert.equal(model.days_7.estimate,null);
  assert.match(model.reason,/did not return a review for this listing/);
 }
});

test('Etsy zero-review markup overrides shop ratings embedded in Product metadata',async()=>{
 const id=4584021759;
 const html=`<script type="application/ld+json">{"@type":"Product","url":"https://www.etsy.com/listing/${id}","aggregateRating":{"reviewCount":9716}}</script>
  <div data-appears-component-name="listing_page_reviews_container_top">
   <div><h2>Be the first to review this item</h2><p>No reviews yet. See what customers say about other items from this shop.</p></div>
  </div>`;
 const model=await getSalesEstimate({listing:{listing_id:id,num_favorers:13},client:{
  getPublicListingHTML:async()=>html,get:async()=>{throw Error('No API request should be needed')}
 }});
 assert.equal(model.inputs.listing_all_reviews,0);
 assert.equal(model.lifetime.estimate,null);
});
