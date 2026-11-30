import {createRemoteJWKSet,jwtVerify} from "jose";
const PROJECT="rflofficial";
const JWKS=createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const fail=(message,status=400)=>json({error:message},status);
const isDate=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(new Date(x+"T00:00:00Z").getTime());
const text=(x,max)=>typeof x==="string"?x.trim().slice(0,max):"";
const bool=x=>x?1:0;
async function identity(request,env){const bearer=request.headers.get("Authorization")||"";if(!bearer.startsWith("Bearer "))throw {status:401,message:"Sign in required."};let payload;try{({payload}=await jwtVerify(bearer.slice(7),JWKS,{issuer:"https://securetoken.google.com/"+PROJECT,audience:PROJECT,algorithms:["RS256"]}))}catch{throw {status:401,message:"Your session is invalid or expired."}}const uid=payload.sub;if(typeof uid!=="string"||!uid||payload.firebase?.sign_in_provider==="anonymous")throw {status:401,message:"Approved account required."};const profile=await env.DB.prepare("SELECT uid,role FROM packaway_users WHERE uid = ? AND active = 1").bind(uid).first();if(!profile)throw {status:403,message:"This Firebase account has not been approved for PackAway."};return profile}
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
if(path[0]==="trips"&&path.length===1){
 if(method==="GET"){const result=await env.DB.prepare("SELECT id,name,destination,departure,return_date,created_at FROM packaway_trips ORDER BY departure ASC").all();return json({trips:result.results||[]})}
 if(method==="POST"){requireAdmin(user);const b=await parse(request),name=text(b.name,100),destination=text(b.destination,100);if(!name||!isDate(b.departure)||b.return_date&&!isDate(b.return_date))return fail("Provide a holiday name and a valid departure date.");if(b.return_date&&b.return_date<b.departure)return fail("Return date must follow departure.");const id=uuid();await env.DB.prepare("INSERT INTO packaway_trips(id,name,destination,departure,return_date,created_by) VALUES(?,?,?,?,?,?)").bind(id,name,destination,b.departure,b.return_date||null,user.uid).run();return json({trip:{id,name,destination,departure:b.departure,return_date:b.return_date||null}},201)}
}
if(path[0]==="trips"&&path[1]&&path.length>=2){
 const id=path[1];await tripAccess(env.DB,id,user);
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