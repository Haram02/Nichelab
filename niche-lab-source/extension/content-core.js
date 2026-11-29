// Shared by search cards, listing pages and detail panels.
(()=>{
 const defaultMethod='reviews_plus_favorites';
 function selectModel(data,method=defaultMethod){
  const model=data?.sales_estimate;if(!model)return null;
  const user=method!=='reviews_only';
  return {...model,active_method:user?defaultMethod:'reviews_only',
   lifetime:(user?model.comparisons?.user_formula:model.comparisons?.reviews_only)||null,
   formula:user?'4 × listing reviews + favorites / 4':'4 × listing reviews'};
 }
 function isProductType(item){
  const t=item?.['@type'];
  return t==='Product'||(Array.isArray(t)&&t.includes('Product'));
 }
 function pageReviewCount(scripts,id,listingFromURL){
  const counts=new Set();
  for(const script of scripts){
   try{
    const data=JSON.parse(script.textContent);
    for(const item of [data,...(Array.isArray(data?.['@graph'])?data['@graph']:[])]){
     if(!isProductType(item)||typeof item.url!=='string'||listingFromURL(item.url)!==String(id))continue;
     const count=item.aggregateRating?.reviewCount;
     if(Number.isSafeInteger(count)&&count>=0)counts.add(count);
    }
   }catch{continue}
  }
  return counts.size===1?counts.values().next().value:null;
 }
 // True when the page declares this listing as a Product. Etsy omits aggregateRating for
 // listings with no reviews, so "Product found, no rating" must NOT fall through to page text.
 function pageHasListingProduct(scripts,id,listingFromURL){
  for(const script of scripts){
   try{
    const data=JSON.parse(script.textContent);
    for(const item of [data,...(Array.isArray(data?.['@graph'])?data['@graph']:[])]){
     if(isProductType(item)&&typeof item.url==='string'&&listingFromURL(item.url)===String(id))return true;
    }
   }catch{continue}
  }
  return false;
 }
 function visiblePageReviewCount(root){
  const heading=root.querySelector('[data-reviews-section-heading]');
  if(!heading)return null;
  const shopBlock=/(?:reviews?\s+(?:for|of)\s+this\s+shop|shop\s+reviews?)/i;
  // Stay inside the item-review section. Climbing higher reaches the shop-review block,
  // which is how a listing with no reviews ended up showing the shop's total.
  for(let section=heading.parentElement,depth=0;section&&depth<2;section=section.parentElement,depth++){
   const text=section.textContent||'';
   if(shopBlock.test(text))return null;
   const counts=new Set();
   for(const m of text.matchAll(/\(([\d,]+)\s+reviews?\)/gi)){
    const count=Number(m[1].replaceAll(',',''));
    if(Number.isSafeInteger(count)&&count>=0)counts.add(count);
   }
   if(counts.size===1)return counts.values().next().value;
   if(counts.size>1)return null;
  }
  return null;
 }
 // Extract a listing card's own review count on search/main/shop grids without
 // matching shop-level review summaries.
 function cardReviewCount(card){
  if(!card)return null;
  const text=(card.textContent||'').replace(/\s+/g,' ');
  if(/(?:reviews?\s+(?:for|of)\s+this\s+shop|shop\s+reviews?)/i.test(text))return null;
  const counts=new Set();
  for(const m of text.matchAll(/(?:\(\s*([\d,]+)\s*\)|([\d,]+)\s+reviews?)/gi)){
   const raw=(m[1]||m[2]||'').replaceAll(',','');
   if(!raw)continue;
   const count=Number(raw);
   if(Number.isSafeInteger(count)&&count>=0)counts.add(count);
  }
  return counts.size===1?counts.values().next().value:null;
 }
 function withPageReviewCount(data,count){
  const model=data.sales_estimate;
  if(!model||count===null||count===undefined||count===model.inputs?.listing_all_reviews)return data;
  const favorites=data.listing.favorites,shopSales=data.listing.shop_sales;
  const knownSales=Number.isSafeInteger(shopSales)&&shopSales>=0;
  const cap=value=>knownSales?Math.min(value,shopSales):value;
  const scenario=extra=>{
   const raw=Math.round(count*4+extra);
   return {estimate:cap(raw),scenario_low:cap(Math.floor(count*2+extra)),scenario_high:cap(Math.ceil(count*8+extra)),capped_by_shop_total:cap(raw)!==raw};
  };
  const valid=count>0&&(!knownSales||count<=shopSales);
  const reason=count===0?'Etsy shows zero item reviews.':
   !valid?'The listing review count exceeds reported shop sales.':
   'Recent estimates are unavailable because the Etsy page and server review counts differ.';
  return {...data,sales_estimate:{...model,source:'Etsy public listing page',reason,
   inputs:{...model.inputs,listing_all_reviews:count,listing_favorites:favorites,listing_reviews_7d:null,listing_reviews_30d:null},
   comparisons:{reviews_only:valid?scenario(0):null,user_formula:valid&&Number.isSafeInteger(favorites)&&favorites>=0?scenario(favorites/4):null},
   days_7:null,days_30:null}};
 }
 function matchesListing(data,id){return String(data?.listing?.listing_id)===String(id)}
 function cardTarget(anchor,listingFromURL){
  const card=anchor.closest('[data-listing-id]')||anchor.closest('li');if(!card)return null;
  const declared=card.getAttribute('data-listing-id');
  if(declared&&(!/^\d+$/.test(declared)||Number(declared)<=0||!Number.isSafeInteger(Number(declared))))return null;
  const id=declared||listingFromURL(anchor.href);return id?{card,id:String(id)}:null;
 }
 function evidence(data,method=defaultMethod){
  const model=selectModel(data,method),reviews=model?.inputs?.listing_all_reviews,favorites=model?.inputs?.listing_favorites;
  if(model?.lifetime?.estimate==null)return model?.reason||'Insufficient evidence for this formula.';
  const formula=model.active_method===defaultMethod?`${reviews} reviews × 4 + ${favorites} favorites ÷ 4`:`${reviews} reviews × 4`;
  const source=model.source?.startsWith('Etsy API listing reviews')?' Etsy API count; public total unverified.':'';
  return `${formula} = ${model.lifetime.estimate} (rounded${model.lifetime.capped_by_shop_total?', capped by shop total':''}).${source}`;
 }
 globalThis.NicheLabContent={selectModel,matchesListing,cardTarget,cardReviewCount,evidence,defaultMethod,pageReviewCount,pageHasListingProduct,visiblePageReviewCount,withPageReviewCount};
})();
