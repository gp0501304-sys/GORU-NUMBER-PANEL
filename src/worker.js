const API = "https://agent-api.unixsms.com";
const json = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{"content-type":"application/json"}});
const esc = s => String(s ?? "").replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
async function tg(env, method, payload={}) {
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
  const d = await r.json(); if (!d.ok) console.error("Telegram API error", d); return d;
}
async function send(env, chat, text, extra={}) {
  return tg(env,"sendMessage",{chat_id:chat,text,parse_mode:"HTML",...extra});
}
async function unix(env, path, options={}) {
  const r = await fetch(API+path,{...options,headers:{"Authorization":`Bearer ${env.UNIXSMS_API_KEY}`,"content-type":"application/json",...(options.headers||{})}});
  const body=await r.text(); let data; try{data=JSON.parse(body)}catch{data={raw:body}}
  if(!r.ok) throw new Error(`UnixSMS API ${r.status}: ${JSON.stringify(data).slice(0,500)}`);
  return data;
}
function rows(data) {
  if(Array.isArray(data)) return data;
  if(data?.data && typeof data.data === "object") {
    const nested = rows(data.data);
    if(nested.length) return nested;
  }
  for(const k of ["items","results","ranges","numbers","clients","records"]) if(Array.isArray(data?.[k])) return data[k];
  return [];
}
function field(o, keys) { for(const k of keys) if(o?.[k]!==undefined && o[k]!==null) return o[k]; return "—"; }
async function isAdmin(env,id){return String(id)===String(env.ADMIN_TELEGRAM_ID);}
async function handleMessage(env,msg) {
  const chat=msg.chat.id, user=msg.from?.id, text=(msg.text||"").trim();
  if(!text) return;
  if(text==="/start" || text==="/help"){
    return send(env,chat,"<b>GORU NUMBER PANEL</b>\n\n/ranges — Browse available ranges\n/mynumbers — My allocated numbers\n/account — My linked account\n/help — Help\n\nChoose a range to view numbers. Requests are sent to the admin for approval.");
  }
  if(text==="/ranges"){
    try {
      const data=await unix(env,"/v1/ranges?page=1&page_size=30");
      const list=rows(data);
      if(!list.length) return send(env,chat,"No ranges were returned by UnixSMS.");
      const keyboard=list.slice(0,25).map(x=>[{text:`${field(x,["range_name","name","title","country","range_prefix","prefix"])} · ID ${field(x,["id","range_id"])}`,callback_data:`r:${field(x,["id","range_id"])}`}]);
      return send(env,chat,"<b>Available ranges</b>\nSelect one:",{reply_markup:{inline_keyboard:keyboard}});
    } catch(e){return send(env,chat,"Could not load ranges: "+esc(e.message));}
  }
  if(text==="/mynumbers"){
    try {
      const link=await env.DB.prepare("SELECT client_id FROM client_links WHERE telegram_id=?").bind(String(user)).first();
      if(!link) return send(env,chat,"Your Telegram account is not linked yet. Contact the panel admin.");
      const data=await unix(env,"/v1/numbers?allocation=allocated&page=1&page_size=100");
      const list=rows(data);
      const belongsToClient = n => {
        const a=n?.assigned_client;
        if(a===null || a===undefined) return false;
        if(typeof a==="object") return String(a.id ?? a.client_id ?? "")===String(link.client_id);
        return String(a)===String(link.client_id);
      };
      const mine=list.filter(belongsToClient);
      if(!mine.length) return send(env,chat,"No numbers assigned to your account were found. The API may be returning only available numbers or a different assignment filter.");
      const lines=mine.slice(0,40).map(n=>`• <b>${esc(field(n,["number","phone_number","msisdn"]))}</b>\n  Range: ${esc(field(n,["range_name","range_id"]))} · ID: ${esc(field(n,["id","number_id"]))} · Status: ${esc(field(n,["status"]))}`);
      return send(env,chat,`<b>Your allocated numbers</b> (showing ${Math.min(mine.length,40)} of ${mine.length})\n\n`+lines.join("\n\n"));
    } catch(e){return send(env,chat,"Could not load your allocated numbers: "+esc(e.message));}
  }
  if(text==="/account"){
    const m=await env.DB.prepare("SELECT client_id FROM client_links WHERE telegram_id=?").bind(String(user)).first();
    return send(env,chat,m?`Your UnixSMS client ID: <b>${m.client_id}</b>`:"Your Telegram account is not linked yet. Contact the panel admin.");
  }
  if(text.startsWith("/link") || text.startsWith("/approve") || text.startsWith("/reject") || text==="/pending"){
    if(!(await isAdmin(env,user))) return send(env,chat,"Admin only.");
    const p=text.split(/\s+/);
    if(p[0]==="/link" && p.length===3){
      await env.DB.prepare("INSERT INTO client_links(telegram_id,client_id) VALUES(?,?) ON CONFLICT(telegram_id) DO UPDATE SET client_id=excluded.client_id").bind(p[1],Number(p[2])).run();
      return send(env,chat,`Linked Telegram ID ${esc(p[1])} to UnixSMS client ${esc(p[2])}.`);
    }
    if(p[0]==="/pending"){
      const q=await env.DB.prepare("SELECT id,telegram_id,number_id,range_id,created_at FROM requests WHERE status='pending' ORDER BY id DESC LIMIT 30").all();
      return send(env,chat,q.results?.length?q.results.map(x=>`#${x.id} · TG ${x.telegram_id} · Number ${x.number_id} · Range ${x.range_id}`).join("\n"):"No pending requests.");
    }
    if((p[0]==="/approve"||p[0]==="/reject") && p[1]){
      const req=await env.DB.prepare("SELECT * FROM requests WHERE id=? AND status='pending'").bind(Number(p[1])).first();
      if(!req) return send(env,chat,"Pending request not found.");
      if(p[0]==="/reject"){
        await env.DB.prepare("UPDATE requests SET status='rejected' WHERE id=?").bind(req.id).run();
        await send(env,req.telegram_id,`Your number request #${req.id} was rejected by admin.`);
        return send(env,chat,"Request rejected.");
      }
      const link=await env.DB.prepare("SELECT client_id FROM client_links WHERE telegram_id=?").bind(req.telegram_id).first();
      if(!link) return send(env,chat,"This Telegram user has no linked UnixSMS client ID. Use /link TELEGRAM_ID CLIENT_ID first.");
      try {
        const result=await unix(env,"/v1/allocations",{method:"POST",body:JSON.stringify({client_id:Number(link.client_id),number_ids:[Number(req.number_id)],payment_term:env.DEFAULT_PAYMENT_TERM||"monthly",client_price_per_sms:Number(env.CLIENT_PRICE_PER_SMS||0),notes:"GORU NUMBER PANEL request #"+req.id})});
        await env.DB.prepare("UPDATE requests SET status='approved',admin_result=? WHERE id=?").bind(JSON.stringify(result).slice(0,4000),req.id).run();
        await send(env,req.telegram_id,`Your request #${req.id} was approved and sent to UnixSMS for allocation.\n${esc(JSON.stringify(result).slice(0,1200))}`);
        return send(env,chat,"Approved. UnixSMS allocation request submitted.");
      } catch(e){return send(env,chat,"Allocation failed; request remains pending. "+esc(e.message));}
    }
    return send(env,chat,"Admin commands:\n/link TELEGRAM_ID CLIENT_ID\n/pending\n/approve REQUEST_ID\n/reject REQUEST_ID");
  }
  return send(env,chat,"Use /ranges to browse numbers or /help for commands.");
}
async function handleCallback(env,q){
  const chat=q.message.chat.id, user=q.from.id, data=q.data||"";
  await tg(env,"answerCallbackQuery",{callback_query_id:q.id});
  if(data.startsWith("r:")){
    const id=Number(data.slice(2)); if(!Number.isInteger(id)||id<=0) return;
    try{
      const result=await unix(env,`/v1/numbers?range_id=${id}&status=available&page=1&page_size=20`);
      const list=rows(result);
      if(!list.length) return send(env,chat,"No available numbers found in this range.");
      const keyboard=list.slice(0,20).map(n=>[{text:`${field(n,["number","phone_number","msisdn"])} · ID ${field(n,["id","number_id"])}`,callback_data:`n:${field(n,["id","number_id"])}:${id}`}]);
      return send(env,chat,"<b>Available numbers</b>\nTap a number to request it:",{reply_markup:{inline_keyboard:keyboard}});
    }catch(e){return send(env,chat,"Could not load numbers: "+esc(e.message));}
  }
  if(data.startsWith("n:")){
    const [,num,range]=data.split(":"); const numberId=Number(num),rangeId=Number(range);
    if(!Number.isInteger(numberId)||numberId<=0) return;
    const result=await env.DB.prepare("INSERT INTO requests(telegram_id,number_id,range_id,status,created_at) VALUES(?,?,?,'pending',?)").bind(String(user),numberId,rangeId,new Date().toISOString()).run();
    const id=result.meta?.last_row_id;
    await send(env,chat,`Request #${id} submitted. Admin approval is required before allocation.`);
    if(env.ADMIN_TELEGRAM_ID) await send(env,env.ADMIN_TELEGRAM_ID,`New number request #${id}\nTelegram ID: ${user}\nNumber ID: ${numberId}\nRange ID: ${rangeId}\nApprove: /approve ${id}\nReject: /reject ${id}`);
  }
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(request.method==="GET" && url.pathname==="/") return new Response("GORU NUMBER PANEL is running.");
  if(request.method==="GET" && url.pathname==="/health") return json({ok:true,service:"GORU NUMBER PANEL"});
  if(request.method!=="POST" || url.pathname!=="/telegram/webhook") return new Response("Not found",{status:404});
  if(env.TELEGRAM_WEBHOOK_SECRET && request.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.TELEGRAM_WEBHOOK_SECRET) return new Response("Forbidden",{status:403});
  let update; try{update=await request.json()}catch{return new Response("Bad JSON",{status:400});}
  try{
    if(update.message) await handleMessage(env,update.message);
    if(update.callback_query) await handleCallback(env,update.callback_query);
  }catch(e){console.error(e); const chat=update.message?.chat?.id||update.callback_query?.message?.chat?.id;if(chat) await send(env,chat,"Something went wrong. Please try again or contact admin.");}
  return new Response("OK");
 }
};
