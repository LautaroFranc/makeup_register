/**
 * Generates a self-contained `javascript:` bookmarklet for mobile browsers
 * (Chrome Android / Safari iOS) that reads the active supplier cart
 * (Tiendanube, Shopify, WooCommerce, or generic DOM) and opens
 * `<appOrigin>/expenses/import#cart=<base64>` without requiring cross-origin fetch.
 */
export function buildMobileCartBookmarklet(appOrigin: string): string {
  const cleanOrigin = (appOrigin || "")
    .trim()
    .replace(/\/+$/, "");

  const scriptBody = `(function(){
  var ORIGIN=${JSON.stringify(cleanOrigin)};
  function parsePrice(r){
    if(typeof r==="number")return isFinite(r)?r:0;
    var s=String(r||"").replace(/\\s+/g,"").replace(/[^\\d.,-]/g,"").trim();
    if(!s)return 0;
    var lc=s.lastIndexOf(","),ld=s.lastIndexOf(".");
    if(lc>ld)return parseFloat(s.replace(/\\./g,"").replace(",","."))||0;
    if(ld!==-1&&lc===-1){
      var ad=s.slice(ld+1);
      if(ad.length===3&&/^\\d+$/.test(ad))return parseFloat(s.replace(/\\./g,""))||0;
    }
    return parseFloat(s.replace(/,/g,""))||0;
  }
  function abs(h){
    if(!h)return "";
    try{return new URL(h,location.origin).href;}catch(e){return "";}
  }
  function pricesFrom(el){
    if(!el)return [];
    var c=el.cloneNode(true);
    var bad=c.querySelectorAll("del,s,strike,[class*='compare'],[class*='tachado'],[class*='old'],[class*='before'],[class*='was']");
    for(var i=0;i<bad.length;i++)bad[i].remove();
    var ap=el.getAttribute&&(el.getAttribute("data-unit-price")||el.getAttribute("data-price")||el.getAttribute("data-item-price")||el.getAttribute("content"));
    if(ap){var pv=parsePrice(ap);if(pv>0)return [pv];}
    var txt=(c.textContent||"").replace(/\\s+/g," ").trim();
    var ms=txt.match(/(?:\\$|ARS\\s*\\$?|USD\\s*\\$?)\\s*[\\d.,]+/gi)||[];
    var out=[];
    for(var j=0;j<ms.length;j++){var v=parsePrice(ms[j]);if(v>0)out.push(v);}
    return out;
  }
  function showBanner(msg,href){
    var old=document.getElementById("__mr_bm_bar");
    if(old)old.remove();
    var b=document.createElement("div");
    b.id="__mr_bm_bar";
    b.style.cssText="position:fixed;top:12px;left:12px;right:12px;z-index:2147483647;background:#0f172a;color:#fff;padding:12px 14px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.35);font-family:sans-serif;font-size:13px;display:flex;align-items:center;justify-content:space-between;gap:10px";
    var t=document.createElement("span");
    t.textContent=msg;
    b.appendChild(t);
    var acts=document.createElement("div");
    acts.style.cssText="display:flex;align-items:center;gap:8px;flex-shrink:0";
    if(href){
      var a=document.createElement("a");
      a.href=href;
      a.target="_blank";
      a.rel="noopener noreferrer";
      a.textContent="Abrir Sistema ->";
      a.style.cssText="background:#10b981;color:#fff;text-decoration:none;font-weight:700;padding:8px 12px;border-radius:8px;white-space:nowrap";
      acts.appendChild(a);
    }
    var x=document.createElement("button");
    x.type="button";
    x.textContent="✕";
    x.onclick=function(){b.remove();};
    x.style.cssText="background:#334155;color:#fff;border:none;border-radius:6px;padding:6px 9px;cursor:pointer;font-weight:700";
    acts.appendChild(x);
    b.appendChild(acts);
    document.body.appendChild(b);
  }
  function detectPlat(doc){
    var h=(doc.documentElement&&doc.documentElement.innerHTML)||"";
    if(window.Shopify||h.indexOf("cdn.shopify.com")!==-1||h.indexOf("Shopify.shop")!==-1)return "shopify";
    if(window.LS||h.indexOf("tiendanube")!==-1||h.indexOf("nuvemshop")!==-1||doc.querySelector("[data-store*='cart']"))return "tiendanube";
    if(h.indexOf("woocommerce")!==-1||h.indexOf("wc-cart")!==-1||doc.querySelector(".woocommerce-cart-form"))return "woocommerce";
    return "generic";
  }
  function fromDoc(doc){
    var sels=[".js-cart-item","[data-store^='cart-item']",".cart-item","tr.woocommerce-cart-form__cart-item",".woocommerce-mini-cart-item","[class*='cart-item']","[class*='cartItem']","[class*='carrito'] tr","table tbody tr"];
    var rows=[];
    for(var si=0;si<sels.length;si++){
      var ns=[].slice.call(doc.querySelectorAll(sels[si])).filter(function(n){
        var tx=(n.textContent||"").trim();
        return tx.length>4&&/\\$\\s*\\d|[\\d.,]{2,}/.test(tx);
      });
      if(ns.length){rows=ns;break;}
    }
    var out=[];
    for(var ri=0;ri<rows.length;ri++){
      var r=rows[ri];
      var le=r.querySelector("a[href*='/productos/']")||r.querySelector("a[href*='/product']")||r.querySelector("a[href]:not([href='#']):not([href*='delete']):not([href*='remove'])");
      var ne=r.querySelector(".js-cart-item-name,.cart-item-name,.product-name,td.product-name a")||le||r.querySelector("h2,h3,h4,strong");
      var name=(ne&&ne.textContent||"").replace(/\\s+/g," ").trim();
      if(!name||name.length<2)continue;
      var qi=r.querySelector("input.js-cart-quantity-input")||r.querySelector("input[type='number']")||r.querySelector("input[name*='quantity'],input[name*='qty']");
      var qty=1;
      if(qi){qty=Math.max(1,parseInt(qi.value||"1",10)||1);}
      else{var qb=r.querySelector("[class*='qty'],[class*='quantity'],.cantidad");if(qb)qty=Math.max(1,parseInt(qb.textContent||"1",10)||1);}
      var up=r.querySelector(".js-cart-item-unit-price,[data-unit-price],[data-item-price],td.product-price,.unit-price,.precio-unitario,.cart-item-price");
      var sb=r.querySelector(".js-cart-item-subtotal,td.product-subtotal,[data-subtotal],[class*='subtotal'],[class*='item-total']");
      var gp=r.querySelector("[data-price],[class*='price']:not([class*='compare']),[class*='precio']:not([class*='compare']),.amount");
      var cost=0;
      if(up)cost=pricesFrom(up)[0]||0;
      if(cost<=0&&gp&&gp!==sb){
        var cs=pricesFrom(gp);
        if(cs.length){
          var cl=String(gp.className||"").toLowerCase();
          cost=(cl.indexOf("subtotal")!==-1||cl.indexOf("total")!==-1)&&qty>1?Number((cs[0]/qty).toFixed(2)):cs[0];
        }
      }
      if(cost<=0&&sb){var sv=pricesFrom(sb)[0]||0;if(sv>0)cost=qty>1?Number((sv/qty).toFixed(2)):sv;}
      if(cost<=0){
        var allP=pricesFrom(r);
        if(allP.length>=2&&qty>1){
          var um=allP.find(function(p1){return allP.some(function(p2){return p2>p1&&Math.abs(p2-p1*qty)<=p1*0.05;});});
          cost=um||allP[0];
        }else if(allP.length>=1){
          cost=qty>1&&allP.length===1?Number((allP[0]/qty).toFixed(2)):allP[0];
        }
      }
      var im=r.querySelector("img");
      var mUrl=abs(im&&(im.getAttribute("src")||im.getAttribute("data-src")||(im.getAttribute("data-srcset")||"").split(" ")[0]));
      var sku=r.getAttribute("data-item-id")||r.getAttribute("data-product-id")||r.getAttribute("data-sku")||"";
      var vid=r.getAttribute("data-variant-id")||(r.querySelector("[data-variant-id]")&&r.querySelector("[data-variant-id]").getAttribute("data-variant-id"))||"";
      out.push({n:name,q:qty,c:cost,s:sku,v:vid,u:abs(le&&le.getAttribute("href")),m:mUrl});
    }
    return out;
  }
  function sendToApp(plat,dom,items){
    if(!items||!items.length){
      showBanner("No encontre productos en esta vista. Abri el carrito e intenta de nuevo.");
      return;
    }
    var payload={d:dom,p:plat,i:items};
    var b64=btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
    var target=ORIGIN+"/expenses/import#cart="+encodeURIComponent(b64);
    var w=null;
    try{w=window.open(target,"_blank");}catch(e){}
    if(!w){showBanner(items.length+" producto(s) listos del carrito",target);}
  }
  var plat=detectPlat(document);
  var dom=location.hostname.replace(/^www\\./i,"").toLowerCase();
  if(plat==="tiendanube"&&window.LS&&window.LS.cart&&window.LS.cart.items&&window.LS.cart.items.length){
    var lsItems=[];
    for(var k=0;k<window.LS.cart.items.length;k++){
      var it=window.LS.cart.items[k];
      var ru=Number(it.unit_price||it.price||0),uc=ru;
      var q=Math.max(1,Number(it.quantity)||1);
      if(it.unit_price_short){var ps=parsePrice(it.unit_price_short);if(ps>0)uc=ps;}
      else if(ru>0&&it.subtotal_short){var psub=parsePrice(it.subtotal_short);if(psub>0&&Math.abs(ru/100-psub/q)<1)uc=Number((ru/100).toFixed(2));}
      lsItems.push({n:it.name||it.product_name||"",q:q,c:Number(uc.toFixed(2)),s:String(it.sku||it.product_id||""),v:String(it.variant_id||it.id||""),u:abs(it.url||it.product_url),m:abs((it.featured_image&&it.featured_image.url)||it.image)});
    }
    if(lsItems.length){sendToApp("tiendanube-ls",dom,lsItems);return;}
  }
  if(plat==="shopify"){
    fetch("/cart.js",{credentials:"include"}).then(function(r){return r.ok?r.json():null;}).then(function(c){
      var out=[];
      if(c&&c.items){
        for(var idx=0;idx<c.items.length;idx++){
          var x=c.items[idx];
          out.push({n:x.product_title||x.title||"",q:Number(x.quantity)||1,c:Number((((x.final_price!=null?x.final_price:x.price)||0)/100).toFixed(2)),s:x.sku||String(x.variant_id||x.id||""),v:String(x.variant_id||x.id||""),u:abs(x.url),m:abs(x.image||(x.featured_image&&x.featured_image.url))});
        }
      }
      sendToApp("shopify",dom,out.length?out:fromDoc(document));
    }).catch(function(){sendToApp("shopify",dom,fromDoc(document));});
    return;
  }
  if(plat==="woocommerce"){
    fetch("/wp-json/wc/store/cart",{credentials:"include"}).then(function(r){return r.ok?r.json():null;}).then(function(c){
      var out=[];
      if(c&&c.items){
        var mu=Number((c.totals&&c.totals.currency_minor_unit)!=null?c.totals.currency_minor_unit:2),fc=Math.pow(10,mu);
        for(var idx=0;idx<c.items.length;idx++){
          var x=c.items[idx];
          out.push({n:x.name||"",q:Number(x.quantity)||1,c:Number((Number((x.prices&&x.prices.price)||0)/fc).toFixed(2)),s:x.sku||String(x.id||""),v:String(x.id||""),u:abs(x.permalink),m:abs(x.images&&x.images[0]&&x.images[0].src)});
        }
      }
      sendToApp("woocommerce",dom,out.length?out:fromDoc(document));
    }).catch(function(){sendToApp("woocommerce",dom,fromDoc(document));});
    return;
  }
  var domItems=fromDoc(document);
  if(domItems.length){sendToApp(plat,dom,domItems);return;}
  if(plat==="tiendanube"){
    fetch("/cart",{credentials:"include"}).then(function(r){return r.ok?r.text():"";}).then(function(t){
      if(!t){sendToApp(plat,dom,[]);return;}
      var pd=new DOMParser().parseFromString(t,"text/html");
      sendToApp(plat,dom,fromDoc(pd));
    }).catch(function(){sendToApp(plat,dom,[]);});
    return;
  }
  sendToApp(plat,dom,[]);
})();`;

  return `javascript:${scriptBody.replace(/\n\s*/g, "")}`;
}
