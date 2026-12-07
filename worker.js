const PROJECT="rflofficial";
const KEYS_URL="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const fromB64Url=s=>{const input=s.replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(input.padEnd(Math.ceil(input.length/4)*4,"=")),c=>c.charCodeAt(0))};
let cachedKeys=null,cachedAt=0;
async function verifyFirebase(token){const parts=token.split(".");if(parts.length!==3)throw Error("Malformed token");const header=JSON.parse(new TextDecoder().decode(fromB64Url(parts[0])));const claims=JSON.parse(new TextDecoder().decode(fromB64Url(parts[1])));if(header.alg!=="RS256"||typeof header.kid!=="string")throw Error("Invalid algorithm");const now=Math.floor(Date.now()/1000);if(claims.aud!==PROJECT||claims.iss!=="https://securetoken.google.com/"+PROJECT||!claims.sub||![claims.exp,claims.iat,claims.auth_time].every(Number.isFinite)||claims.exp<=now||claims.iat>now+60||claims.auth_time>now+60)throw Error("Invalid token claims");if(!cachedKeys||Date.now()-cachedAt>3600000){const response=await fetch(KEYS_URL);if(!response.ok)throw Error("Key lookup failed");cachedKeys=(await response.json()).keys;cachedAt=Date.now()}let jwk=cachedKeys.find(k=>k.kid===header.kid);if(!jwk){cachedKeys=null;const response=await fetch(KEYS_URL);if(!response.ok)throw Error("Key lookup failed");cachedKeys=(await response.json()).keys;cachedAt=Date.now();jwk=cachedKeys.find(k=>k.kid===header.kid)}if(!jwk)throw Error("Unknown key");const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);const valid=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,fromB64Url(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));if(!valid)throw Error("Invalid signature");return claims}
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const fail=(message,status=400)=>json({error:message},status);
const isDate=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(new Date(x+"T00:00:00Z").getTime());
const text=(x,max)=>typeof x==="string"?x.trim().slice(0,max):"";
const bool=x=>x===true||x===1?1:0;
const categories=["Clothing","Toiletries","Electronics","Documents","Health","Accessories","Other"];
async function identity(request,env){const bearer=request.headers.get("Authorization")||"";if(!bearer.startsWith("Bearer "))throw {status:401,message:"Sign in required."};let payload;try{payload=await verifyFirebase(bearer.slice(7))}catch{throw {status:401,message:"Your session is invalid or expired."}}const uid=payload.sub;if(typeof uid!=="string"||!uid||payload.firebase?.sign_in_provider==="anonymous")throw {status:401,message:"Approved account required."};const profile=await env.DB.prepare("SELECT uid,role FROM packaway_users WHERE uid = ? AND active = 1").bind(uid).first();if(!profile)throw {status:403,message:"This Firebase account has not been approved for PackAway."};return profile}
async function parse(request){try{return await request.json()}catch{throw {status:400,message:"Invalid JSON."}}}
async function tripAccess(db,id,user){const trip=await db.prepare("SELECT * FROM packaway_trips WHERE id=?").bind(id).first();if(!trip)throw {status:404,message:"Holiday not found."};return trip}
function requireAdmin(user){if(user.role!=="admin")throw {status:403,message:"Administrator access required."}}
function itemScope(scope){if(!["personal","shared"].includes(scope))throw {status:400,message:"Choose a personal or shared list."};return scope}
const uuid=()=>crypto.randomUUID();
export async function onRequest(context){const {request,env}=context;try{
if(!env.DB)return fail("Cloudflare D1 is not configured. Bind DB to your D1 database.",503);
const url=new URL(request.url),path=url.pathname.replace(/^\/api\/?/,"").split("/").filter(Boolean),method=request.method;
if(method==="OPTIONS")return new Response(null,{status:204,headers:{Allow:"GET,POST,PATCH,DELETE,OPTIONS"}});
const user=await identity(request,env);
if(path[0]==="me"&&path.length===1&&method==="GET")return json({uid:user.uid,role:user.role});
if(path[0]==="extras"){
 const scope=path[1];if(!scope)return fail("Choose a scope.");
 if(scope!=="account")await tripAccess(env.DB,scope,user);
 const allowed=scope==="account"?["wardrobe","template","settings"]:["flight","hotel","limit","return"];
 if(path.length===2&&method==="GET"){const r=await env.DB.prepare("SELECT kind,entry_key,data FROM packaway_extras WHERE owner_uid=? AND scope_key=? ORDER BY entry_key").bind(user.uid,scope).all();return json({entries:(r.results||[]).map(x=>({kind:x.kind,key:x.entry_key,value:JSON.parse(x.data)}))})}
 if(path.length===4&&["PATCH","DELETE"].includes(method)){
  const kind=path[2],key=path[3];if(!allowed.includes(kind)||!(/^[a-zA-Z0-9_-]{1,64}$/.test(key)))return fail("Invalid travel entry.");
  if(method==="DELETE"){await env.DB.prepare("DELETE FROM packaway_extras WHERE owner_uid=? AND scope_key=? AND kind=? AND entry_key=?").bind(user.uid,scope,kind,key).run();return json({ok:true})}
  const b=await parse(request);if(!b||typeof b!=="object"||Array.isArray(b))return fail("Invalid entry.");let v;
  if(kind==="flight"){v={name:text(b.name,100),route:text(b.route,150),date:text(b.date,10),time:text(b.time,5),terminal:text(b.terminal,50),notes:text(b.notes,600)};if(!v.name||!isDate(v.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time))return fail("Enter flight, date and local departure time.");}
  if(kind==="hotel"){v={name:text(b.name,100),address:text(b.address,250),checkin:text(b.checkin,10),checkout:text(b.checkout,10),notes:text(b.notes,600)};if(!v.name||!isDate(v.checkin)||!isDate(v.checkout)||v.checkout<v.checkin)return fail("Enter hotel and valid check-in/check-out dates.");}
  if(kind==="limit"){const amount=Number(b.amount);if(!Number.isFinite(amount)||amount<0||amount>1000000)return fail("Enter a valid GBP limit.");v={amount:Math.round(amount*100)/100};}
  if(kind==="return")v={checked:b.checked===true};
  if(kind==="wardrobe"){v={name:text(b.name,120),category:text(b.category,40),photo:text(b.photo,100000)};if(!v.name||!["Clothing","Accessories"].includes(v.category))return fail("Enter a garment name and category.");if(v.photo&&!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v.photo))return fail("Invalid photo.");}
  if(kind==="template"){v={name:text(b.name,100),items:Array.isArray(b.items)?b.items.slice(0,30).map(i=>({name:text(i?.name,120),category:text(i?.category,40)})):[]};if(!v.name||!v.items.length||v.items.some(i=>!i.name||!categories.includes(i.category)))return fail("Enter a name and 1 to 30 valid items.");}
  if(kind==="settings"){v={theme:["light","dark","system"].includes(b.theme)?b.theme:"system",units:b.units==="f"?"f":"c",nickname:text(b.nickname,60),reminderDays:[1,3,7,14].includes(Number(b.reminderDays))?Number(b.reminderDays):7};}
  await env.DB.prepare("INSERT INTO packaway_extras(owner_uid,scope_key,kind,entry_key,data) VALUES(?,?,?,?,?) ON CONFLICT(owner_uid,scope_key,kind,entry_key) DO UPDATE SET data=excluded.data,updated_at=CURRENT_TIMESTAMP").bind(user.uid,scope,kind,key,JSON.stringify(v)).run();return json({ok:true})
 }
 return fail("Not found.",404)
}

if(path.join("/")==="admin/summary"&&method==="GET"){requireAdmin(user);const counts=await env.DB.prepare("SELECT COUNT(CASE WHEN role='admin' THEN 1 END) AS admins,COUNT(CASE WHEN role='member' THEN 1 END) AS members FROM packaway_users WHERE active=1").first();return json(counts)}
if(path[0]==="trips"&&path.length===1){
 if(method==="GET"){const result=await env.DB.prepare("SELECT id,name,destination,departure,return_date,created_at FROM packaway_trips ORDER BY departure ASC").all();return json({trips:result.results||[]})}
 if(method==="POST"){requireAdmin(user);const b=await parse(request),name=text(b.name,100),destination=text(b.destination,100);if(!name||!isDate(b.departure)||b.return_date&&!isDate(b.return_date))return fail("Provide a holiday name and a valid departure date.");if(b.return_date&&b.return_date<b.departure)return fail("Return date must follow departure.");const id=uuid();await env.DB.prepare("INSERT INTO packaway_trips(id,name,destination,departure,return_date,created_by) VALUES(?,?,?,?,?,?)").bind(id,name,destination,b.departure,b.return_date||null,user.uid).run();return json({trip:{id,name,destination,departure:b.departure,return_date:b.return_date||null}},201)}
}
if(path[0]==="trips"&&path[1]&&path.length>=2){
 const id=path[1];const selectedTrip=await tripAccess(env.DB,id,user);
 if(path[2]==="planner"){
  if(path.length===3&&method==="GET"){const r=await env.DB.prepare("SELECT kind,entry_key,data FROM packaway_planner WHERE trip_id=? AND owner_uid=? ORDER BY entry_key").bind(id,user.uid).all();return json({entries:(r.results||[]).map(x=>({kind:x.kind,key:x.entry_key,value:JSON.parse(x.data)}))})}
  if(path.length===5&&["PATCH","DELETE"].includes(method)){
   const kind=path[3],key=path[4];if(!["day","bag","essential","budget"].includes(kind)||!(/^[a-zA-Z0-9_-]{1,64}$/.test(key)))return fail("Invalid planner entry.");
   if(kind==="day"&&(!isDate(key)||new Date(key+"T00:00:00Z").toISOString().slice(0,10)!==key||key<selectedTrip.departure||(selectedTrip.return_date&&key>selectedTrip.return_date)))return fail("Choose a date within the holiday.");
   if(method==="DELETE"){await env.DB.prepare("DELETE FROM packaway_planner WHERE trip_id=? AND owner_uid=? AND kind=? AND entry_key=?").bind(id,user.uid,kind,key).run();return json({ok:true})}
   const b=await parse(request);let value;
   if(kind==="day")value={daytime:text(b.daytime,300),evening:text(b.evening,300),accessories:text(b.accessories,300),activities:text(b.activities,1500),notes:text(b.notes,1000),ready:b.ready===true};
   if(kind==="bag"){const weight=Number(b.weight),limit=Number(b.limit),name=text(b.name,80);if(!name||!Number.isFinite(weight)||!Number.isFinite(limit)||weight<0||weight>100||limit<=0||limit>100)return fail("Enter a bag name and valid weight and allowance in kg.");value={name,weight,limit}}
   if(kind==="essential")value={checked:b.checked===true};
   if(kind==="budget"){const amount=Number(b.amount),name=text(b.name,100);if(!name||!Number.isFinite(amount)||amount<0||amount>100000)return fail("Enter a valid name and GBP amount.");value={name,amount:Math.round(amount*100)/100}}
   await env.DB.prepare("INSERT INTO packaway_planner(trip_id,owner_uid,kind,entry_key,data) VALUES(?,?,?,?,?) ON CONFLICT(trip_id,owner_uid,kind,entry_key) DO UPDATE SET data=excluded.data,updated_at=CURRENT_TIMESTAMP").bind(id,user.uid,kind,key,JSON.stringify(value)).run();return json({ok:true})
  }
 }
 if(path.length===3&&path[2]==="checklist"&&method==="GET"){const data=await env.DB.prepare("SELECT id,scope,name,category,quantity,packed,need_to_buy,bought,created_at FROM packaway_items WHERE trip_id=? AND ((scope='personal' AND owner_uid=?) OR (scope='shared' AND owner_uid='')) ORDER BY created_at ASC").bind(id,user.uid).all();const rows=(data.results||[]).map(i=>({...i,packed:!!i.packed,need_to_buy:!!i.need_to_buy,bought:!!i.bought}));return json({personal:rows.filter(i=>i.scope==="personal"),shared:rows.filter(i=>i.scope==="shared")})}
 if(path.length===3&&path[2]==="template"&&method==="POST"){const b=await parse(request),scope=itemScope(b.scope),owner=scope==="personal"?user.uid:"";if(!Array.isArray(b.items)||!b.items.length||b.items.length>30)return fail("Choose 1 to 30 template items.");const entries=b.items.map(i=>({name:text(i?.name,120),category:text(i?.category,40)}));if(entries.some(i=>!i.name||!categories.includes(i.category)))return fail("Invalid template items.");const statements=entries.map(i=>env.DB.prepare("INSERT INTO packaway_items(id,trip_id,scope,owner_uid,name,category,quantity,packed,need_to_buy,bought) SELECT ?,?,?,?,?,?,1,0,0,0 WHERE NOT EXISTS (SELECT 1 FROM packaway_items WHERE trip_id=? AND scope=? AND owner_uid=? AND lower(name)=lower(?))").bind(uuid(),id,scope,owner,i.name,i.category,id,scope,owner,i.name));const results=await env.DB.batch(statements);return json({added:results.reduce((n,r)=>n+(r.meta?.changes||0),0)},201)}
 if(path.length===2&&method==="PATCH"){requireAdmin(user);const b=await parse(request),name=text(b.name,100),destination=text(b.destination,100);if(!name||!isDate(b.departure)||b.return_date&&!isDate(b.return_date)||b.return_date&&b.return_date<b.departure)return fail("Provide a name and valid holiday dates.");await env.DB.prepare("UPDATE packaway_trips SET name=?,destination=?,departure=?,return_date=? WHERE id=?").bind(name,destination,b.departure,b.return_date||null,id).run();return json({trip:{id,name,destination,departure:b.departure,return_date:b.return_date||null}})}
 if(path[2]==="items"){
  if(path.length===3&&method==="GET"){const scope=itemScope(url.searchParams.get("scope"));const data=await env.DB.prepare("SELECT id,name,category,quantity,packed,need_to_buy,bought,created_at FROM packaway_items WHERE trip_id=? AND scope=? AND owner_uid=? ORDER BY created_at ASC").bind(id,scope,scope==="personal"?user.uid:"").all();return json({items:(data.results||[]).map(i=>({...i,packed:!!i.packed,need_to_buy:!!i.need_to_buy,bought:!!i.bought}))})}
  if(path.length===3&&method==="POST"){const b=await parse(request),scope=itemScope(b.scope),name=text(b.name,120),category=text(b.category,40),quantity=Number(b.quantity);if(!name||!["Clothing","Toiletries","Electronics","Documents","Health","Accessories","Other"].includes(category)||!Number.isInteger(quantity)||quantity<1||quantity>999)return fail("Provide an item name, category and quantity from 1 to 999.");const iid=uuid();await env.DB.prepare("INSERT INTO packaway_items(id,trip_id,scope,owner_uid,name,category,quantity,packed,need_to_buy,bought) VALUES(?,?,?,?,?,?,?,?,?,0)").bind(iid,id,scope,scope==="personal"?user.uid:"",name,category,quantity,bool(b.packed),bool(b.need_to_buy)).run();return json({item:{id:iid}},201)}
  if(path.length===4&&["PATCH","DELETE"].includes(method)){
   const scope=itemScope(method==="PATCH"?(await request.clone().json().catch(()=>({}))).scope:url.searchParams.get("scope")),owner=scope==="personal"?user.uid:"",iid=path[3];
   const old=await env.DB.prepare("SELECT id,name,category,quantity,packed,need_to_buy,bought FROM packaway_items WHERE id=? AND trip_id=? AND scope=? AND owner_uid=?").bind(iid,id,scope,owner).first();
   if(!old)return fail("Item not found.",404);
   if(method==="DELETE"){await env.DB.prepare("DELETE FROM packaway_items WHERE id=? AND trip_id=? AND scope=? AND owner_uid=?").bind(iid,id,scope,owner).run();return json({ok:true})}
   const b=await parse(request),name=b.name===undefined?old.name:text(b.name,120),category=b.category===undefined?old.category:text(b.category,40),quantity=b.quantity===undefined?old.quantity:Number(b.quantity);
   if(!name||!["Clothing","Toiletries","Electronics","Documents","Health","Accessories","Other"].includes(category)||!Number.isInteger(quantity)||quantity<1||quantity>999)return fail("Invalid item fields.");
   await env.DB.prepare("UPDATE packaway_items SET name=?,category=?,quantity=?,packed=?,need_to_buy=?,bought=? WHERE id=? AND trip_id=? AND scope=? AND owner_uid=?").bind(name,category,quantity,b.packed===undefined?old.packed:bool(b.packed),b.need_to_buy===undefined?old.need_to_buy:bool(b.need_to_buy),b.bought===undefined?old.bought:bool(b.bought),iid,id,scope,owner).run();return json({ok:true})
  }
 }
}
return fail("Not found.",404);
}catch(e){console.error("PackAway API error",e?.message||e);return fail(e.status?e.message:"Unexpected server error.",e.status||500)}
}
export default { async fetch(request,env) {
 const origin=request.headers.get("Origin");
 const allowed=new Set(["https://kingnathz21.github.io","https://packaway.nmorris210509.workers.dev","https://headless-vooyhklegyk-nmorris210509-140d.wix-site-host.com"]);
 if(origin&&!allowed.has(origin))return new Response("Forbidden origin",{status:403,headers:{"Vary":"Origin"}});
 const headers={"Access-Control-Allow-Methods":"GET,POST,PATCH,DELETE,OPTIONS","Access-Control-Allow-Headers":"Authorization,Content-Type","Vary":"Origin"};
 if(origin)headers["Access-Control-Allow-Origin"]=origin;
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(!new URL(request.url).pathname.startsWith("/api/"))return new Response("PackAway API",{headers});
 const response=await onRequest({request,env});
 const out=new Response(response.body,response);for(const [k,v] of Object.entries(headers))out.headers.set(k,v);return out;
}};
