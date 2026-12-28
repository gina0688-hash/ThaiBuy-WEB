
import { supabase } from "./supabase.js"
import { loadAuth, bindLogout } from "./auth.js"

function escapeHtml(str){
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

const user = await loadAuth()
if(!user) throw new Error("未登入")

bindLogout()

// ======================================
// 取得預設補款銀行帳號
// ======================================

let defaultBankPayment = {}

try{

  const { data, error } = await supabase.rpc(
    "get_second_payment_bank_defaults"
  )

  if(error){

    console.warn("預設銀行資訊載入失敗", error)

  }else{

    defaultBankPayment = data || {}

  }

}catch(error){

  console.warn("預設銀行資訊載入失敗", error)

}

let overviewFilter = "all"
let loadOrdersRunId = 0

let showCompletedOrders = false

// ⭐ 這行你要留就留，不留也可以
showUser(user)

window.loadOrders = async function(){
  const currentRunId = ++loadOrdersRunId

  console.log("🚀 loadOrders開始", currentRunId)
  console.trace("loadOrders 是誰叫的")

  setOverviewLoading(true)
const keyword = document.getElementById("searchInput")?.value.trim() || ""
const statusFilter = document.getElementById("statusFilter")?.value || "all"
const adminStatusFilter = document.getElementById("adminStatusFilter")?.value || "all"

let query = supabase
  .from("orders")
  .select(`
    *,
    order_event_registrations (
      id,
      product_id,
      product_name
    )
  `)
  .order("created_at", { ascending: false })

  // ⭐ 搜尋
if(keyword){
  const upperKeyword = keyword.toUpperCase()

  // ⭐ UUID（系統長ID）就精準搜尋 id
  if(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(keyword)){
    query = query.eq("id", keyword)
  }

  // ⭐ 完整漂亮訂單編號就精準搜尋 order_number
  else if(/^TB\d{8}-\d{4}$/i.test(upperKeyword)){
    query = query.eq("order_number", upperKeyword)
  }

  // ⭐ 其他才模糊搜尋
  else{
    query = query.or(
      `order_number.ilike.%${keyword}%,customer_name.ilike.%${keyword}%,phone.ilike.%${keyword}%,email.ilike.%${keyword}%`
    )
  }
}

const { data: orders, error } = await query

if(currentRunId !== loadOrdersRunId){
  console.log("舊的 loadOrders 已取消", currentRunId)
  return
}

if(error){
  console.error("orders error:", error)
  setOverviewLoading(false)
  return
}
const newBox = document.getElementById("order-new")
const collectingBox = document.getElementById("order-collecting")
const shippingBox = document.getElementById("order-shipping")
const doneBox = document.getElementById("order-done")
const cancelledBox = document.getElementById("order-cancelled")

const countNewEl = document.getElementById("count-new")
const countCollectingEl = document.getElementById("count-collecting")
const countShippingEl = document.getElementById("count-shipping")
const countDoneEl = document.getElementById("count-done")
const countCancelledEl = document.getElementById("count-cancelled")

newBox.innerHTML = ""
collectingBox.innerHTML = ""
shippingBox.innerHTML = ""
doneBox.innerHTML = ""
cancelledBox.innerHTML = ""

let newCount = 0
let collectingCount = 0
let shippingCount = 0
let doneCount = 0
let cancelledCount = 0
let overviewUnsetCount = 0
let overviewCheckingCount = 0
let overviewSecondPaymentUnpaidCount = 0
let overviewSecondPaymentSubmittedCount = 0
let overviewArrivedCount = 0
let overviewCancelledItemCount = 0

  for(const o of orders){

const { data: items } = await supabase
  .from("order_items")
  .select("*")
  .eq("order_id", o.id)

if(currentRunId !== loadOrdersRunId){
  console.log("舊的 loadOrders 中途停止", currentRunId)
  return
}

const money = calcOrderMoney(o, items || [])
const statusText = calcOrderStatus(items || []).text

const hasArrivedItem = (items || []).some(i => i.status === "arrived")
const hasCancelledItem = (items || []).some(i => i.status === "cancelled")

const needSecondPayment = 
  o.need_second_payment === true &&
  Number(o.second_payment_amount || 0) > 0

const secondPaymentStatus = String(o.second_payment_status || "unpaid").trim()

const secondPaymentUnpaid =
  needSecondPayment &&
  secondPaymentStatus !== "submitted" &&
  secondPaymentStatus !== "paid"

const secondPaymentSubmitted =
  needSecondPayment &&
  secondPaymentStatus === "submitted"

const adminStatus = String(o.admin_status || "").trim()

// ⭐ 待處理總覽統計
if(adminStatus === ""){
  overviewUnsetCount++
}

if(adminStatus === "checking"){
  overviewCheckingCount++
}

if(secondPaymentUnpaid){
  overviewSecondPaymentUnpaidCount++
}

if(secondPaymentSubmitted){
  overviewSecondPaymentSubmittedCount++
}

if(hasArrivedItem){
  overviewArrivedCount++
}

if(hasCancelledItem){
  overviewCancelledItemCount++
}

// ⭐ 點待處理總覽卡片後的篩選
if(overviewFilter === "unset" && adminStatus !== ""){
  continue
}

if(overviewFilter === "checking" && adminStatus !== "checking"){
  continue
}

if(overviewFilter === "secondPaymentUnpaid" && !secondPaymentUnpaid){
  continue
}

if(overviewFilter === "secondPaymentSubmitted" && !secondPaymentSubmitted){
  continue
}

if(overviewFilter === "arrived" && !hasArrivedItem){
  continue
}

if(overviewFilter === "cancelledItem" && !hasCancelledItem){
  continue
}


if(statusFilter !== "all"){
  if(statusFilter === "new" && !(statusText.includes("新訂單") || statusText.includes("部分已購買"))){
    continue
  }

  if(statusFilter === "collecting" && !(statusText.includes("已下單") || statusText.includes("等待商品回台"))){
    continue
  }

  if(statusFilter === "shipping" && !(statusText.includes("已回台") || statusText.includes("部分出貨"))){
    continue
  }

  if(statusFilter === "done" && !statusText.includes("已完成")){
    continue
  }

  if(statusFilter === "cancelled" && !statusText.includes("已取消")){
    continue
  }
}

const normalizedAdminStatus = adminStatus

if(adminStatusFilter === "unset" && normalizedAdminStatus !== ""){
  continue
}
if(adminStatusFilter === "checking" && normalizedAdminStatus !== "checking"){
  continue
}
if(adminStatusFilter === "paid" && normalizedAdminStatus !== "paid"){
  continue
}
if(adminStatusFilter === "hold" && normalizedAdminStatus !== "hold"){
  continue
}

    const div = document.createElement("div")
    div.className = "order-card"

    div.innerHTML = `
    <div class="order-summary toggle-btn" data-id="${escapeHtml(o.id)}">

  <div style="
    display:flex;
    justify-content:space-between;
    align-items:center;
    gap:10px;
  ">

    <!-- 左 -->
    <div>
     <div style="font-weight:bold;">
  ${escapeHtml(o.customer_name)}
  <span style="color:#6b7280;margin-left:6px;">
    $${money.totalAmount}
  </span>
</div>

<div style="font-size:13px;color:#f97316;margin-top:4px;font-weight:700;">
  訂單編號：${escapeHtml(o.order_number || o.id)}
</div>

     <div class="v21-summary-meta" style="font-size:13px;color:#6b7280;margin-top:3px;font-weight:500;">
${
  o.bank_last5
  ? `<span style="margin-left:8px;">末五碼：<b>${escapeHtml(o.bank_last5)}</b></span>`
  : ""
}

${
  o.shipping_method
  ? `<span style="margin-left:8px;">${escapeHtml(o.shipping_method)}</span>`
  : ""
}

${
  o.shipping_method === "交貨便"
  ? `<span style="margin-left:8px;color:${money.shippingFeeMode === "cap100" ? "#16a34a" : "#ea580c"};font-weight:700;">
       ${money.shippingFeeMode === "cap100" ? "不累加" : "有累加"}
     </span>`
  : ""
}

${
  o.note
  ? `<span style="margin-left:8px;color:#6b7280;">📝</span>`
  : ""
}
 ${items.length} 項商品

 ${
  o.order_event_registrations?.length > 0
  ? `<span style="
      margin-left:6px;
      padding:3px 8px;
      border-radius:6px;
      background:#fce7f3;
      color:#be185d;
      font-size:12px;
      font-weight:bold;
    ">活動登記</span>`
  : ""
}

${
  items.some(i=>i.status==="cancelled")
  ? `<span style="color:#ef4444;">❌含取消</span>`
  : ""
}

${
  o.need_second_payment && Number(o.second_payment_amount || 0) > 0
  ? `<span style="color:#f59e0b;">需補款 $${Number(o.second_payment_amount || 0).toLocaleString("zh-TW")}</span>`
  : ""
}

${
  money.refundAmount > 0
  ? `<span style="color:#2563eb;">需退款 $${money.refundAmount.toLocaleString("zh-TW")}</span>`
  : ""
}
      </div>
    </div>

    <!-- 右 -->
    <div style="text-align:right;">
      <div style="font-size:12px;color:#9ca3af;">
        ${new Date(o.created_at).toLocaleDateString()}
      </div>

      ${(() => {
        const s = calcOrderStatus(items)
        return `
          <div style="text-align:right">
      
            <div style="font-weight:bold;color:${s.color}">
              ${s.text}
            </div>
      
            <div style="font-size:12px;color:#6b7280;margin-top:4px">
  ${
    {
      checking: "等待對帳",
      paid: "對帳完成",
      hold: "暫停處理"
    }[o.admin_status] || "未設定"
  }
</div>
      
          </div>
        `
      })()}
    </div>

  </div>

</div>

<div id="detail-${o.id}" class="order-detail" style="display:none">
<div class="v2-detail-grid">
<section class="v2-panel v2-wide v2-products"><h4>商品明細</h4>
${items.map(i=>{

          const status = i.status || "pending"
        
          return `
            <div class="v2-item" style="
              opacity:${i.status === "cancelled" ? 0.5 : 1};
              text-decoration:${i.status === "cancelled" ? "line-through" : "none"};
              background:${i.status === "cancelled" ? "#f3f4f6" : "transparent"};
              padding:8px;
              border-radius:6px;
              margin-bottom:8px;
            ">
        
              <div>
                - ${escapeHtml(i.product_name)} / ${escapeHtml(i.variant_name)}
                x ${i.quantity} ($${i.price})
              </div>
        
<button
  data-item-id="${escapeHtml(i.id)}"
  data-status="pending"
  class="status-btn"
  style="
    background:${status==="pending"?"#ef4444":"#e5e7eb"};
    color:${status==="pending"?"white":"black"};
    border:none;
    padding:4px 8px;
    border-radius:6px;
  "
>
  🔄 重置
</button>
              
              <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
        
                <button
                  data-item-id="${escapeHtml(i.id)}"
data-status="ordered"
class="status-btn"
                  style="
                    background:${status==="ordered"?"#2563eb":"#e5e7eb"};
                    color:${status==="ordered"?"white":"black"};
                    border:none;
                    padding:4px 8px;
                    border-radius:6px;
                  "
                >
                  🛒 已購
                </button>
        
               <button
  data-item-id="${escapeHtml(i.id)}"
  data-status="arrived"
  class="status-btn"
  style="
    background:${status==="arrived"?"#16a34a":"#e5e7eb"};
    color:${status==="arrived"?"white":"black"};
    border:none;
    padding:4px 8px;
    border-radius:6px;
  "
>
  📦 到台
</button>
        
               <button
  data-item-id="${escapeHtml(i.id)}"
  data-status="shipped"
  class="status-btn"
  style="
    background:${status==="shipped"?"#f59e0b":"#e5e7eb"};
    color:${status==="shipped"?"white":"black"};
    border:none;
    padding:4px 8px;
    border-radius:6px;
  "
>
  🚚 出貨
</button>
        
                ${
                  i.status === "cancelled"
                  ? `<span style="color:red;font-weight:bold;">❌ 已取消</span>`
                  : `<button onclick="cancelItem('${i.id}', '${o.id}')">取消</button>`
                }
        
              </div>
        
            </div>
          `
        }).join("")}
</section>
<section class="v2-panel v2-finance"><h4>付款管理</h4>
<b>管理狀態：</b>
<select class="admin-status-select" data-id="${escapeHtml(o.id)}">
  <option value="" ${!o.admin_status ? "selected" : ""}>未設定</option>
  <option value="checking" ${o.admin_status==="checking"?"selected":""}>等待對帳</option>
  <option value="paid" ${o.admin_status==="paid"?"selected":""}>對帳完成</option>
  <option value="hold" ${o.admin_status==="hold"?"selected":""}>暫停處理</option>
</select>
<div style="margin-bottom:4px;">
  商品原價合計：
  <span style="font-weight:bold;color:#111827;">
    $${money.originalItemsTotal}
  </span>
</div>

<div style="margin-bottom:4px;">
  運費：
  <span style="font-weight:bold;color:#111827;">
    $${money.shippingFee}
  </span>
</div>

${
  o.shipping_method === "交貨便"
    ? `
      <div style="margin-bottom:4px;">
        運費模式：
        <span style="font-weight:bold;color:${money.shippingFeeMode === "cap100" ? "#16a34a" : "#ea580c"};">
          ${money.shippingFeeMode === "cap100" ? "最高只收100（不累加）" : "超過5000分段累加，分兩單寄送"}
        </span>
      </div>
    `
    : ""
}

<div style="margin-bottom:4px;">
  本次已收：
  <span style="font-weight:bold;color:#2563eb;">
    $${money.totalAmount}
  </span>
</div>

${
  o.need_second_payment && Number(o.second_payment_amount || 0) > 0
    ? `
      <div style="margin-bottom:4px;">
        應補款：
        <span style="font-weight:bold;color:#dc2626;">
          $${Number(o.second_payment_amount || 0)}
        </span>
      </div>
    `
    : ""
}

${
  money.refundAmount > 0
    ? `
      <div style="margin-bottom:4px;">
        應退款：
        <span style="font-weight:bold;color:#2563eb;">
          $${money.refundAmount}
        </span>
      </div>
    `
    : ""
}

  <div style="margin-bottom:4px;">
    末五碼：
    ${
      o.bank_last5
      ? `<span style="font-weight:bold;color:#2563eb;">${escapeHtml(o.bank_last5)}</span>`
      : `<span style="color:#999;">尚未填寫</span>`
    }
  </div>

  <div style="margin-bottom:4px;">
    預計匯款時間：
    ${
      o.expected_remit_time
      ? `<span style="font-weight:bold;color:#2563eb;">${escapeHtml(o.expected_remit_time)}</span>`
      : `<span style="color:#999;">尚未填寫</span>`
    }
  </div>
</section>
<section class="v2-panel v2-second"><h4>二補管理</h4>
<div style="display:flex;justify-content:space-between;align-items:flex-start">

    <div>
      
      ${
        o.need_second_payment
        ? `<span style="color:#dc2626;margin-left:8px;">需補款</span>`
        : `<span style="color:#16a34a;margin-left:8px;">未啟用</span>`
      }
    </div>


    <label style="display:flex;align-items:center;gap:6px;font-size:13px;">
      <input type="checkbox"
        ${o.need_second_payment ? "checked" : ""}
        onchange="updateSecondPayment('${o.id}', this.checked)">
      啟用
    </label>

  </div>


<div style="margin-top:8px;font-size:14px;line-height:1.8;">
  <div>補款狀態：<b>${formatSecondPaymentStatus(o.second_payment_status)}</b></div>
  <div>補款末五碼：${escapeHtml(o.second_payment_last5 || "-")}</div>
<div>補款時間：${escapeHtml(o.second_payment_time || "-")}</div>
<div>補款備註：${escapeHtml(o.second_payment_note || "-")}</div>
</div>

${
  o.second_payment_status === "submitted"
    ? `
      <button
        onclick="confirmSecondPayment('${o.id}')"
        style="margin-top:10px;background:#16a34a;color:white;border:none;padding:8px 12px;border-radius:8px;"
      >
        ✅ 確認補款完成
      </button>
    `
    : ""
}


<div style="margin-top:4px;">
  補款金額：
  <input type="number"
    value="${Number(o.second_payment_amount || 0)}"
    style="width:120px;margin:0;"
    onchange="updateSecondAmount('${o.id}', this.value)">
</div>

<!-- 補款方式設定 -->
<div style="margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb;">

  <div style="font-size:14px;font-weight:bold;margin-bottom:6px;">
    補款方式
  </div>

  <select
    class="second-payment-method"
    style="width:100%;margin-bottom:8px;"
  >
    <option value="ecpay"
      ${(o.second_payment_method || "ecpay") === "ecpay" ? "selected" : ""}>
      綠界金流
    </option>

    <option value="bank"
      ${o.second_payment_method === "bank" ? "selected" : ""}>
      銀行轉帳
    </option>

    <option value="custom"
      ${o.second_payment_method === "custom" ? "selected" : ""}>
      自訂補款方式
    </option>

  </select>

  <!-- 綠界付款資訊 -->
<div class="second-payment-ecpay-fields">

  <div style="font-size:13px;margin-bottom:4px;">
    綠界付款連結
  </div>

  <input
    type="url"
    class="second-payment-ecpay-url"
    value="${escapeHtml(
      (o.second_payment_method || "ecpay") === "ecpay"
        ? (o.second_payment_info || "https://p.ecpay.com.tw/7667E3E")
        : "https://p.ecpay.com.tw/7667E3E"
    )}"
    style="width:100%;box-sizing:border-box;"
  >

</div>


<!-- 銀行轉帳資訊 -->
<div class="second-payment-bank-fields" style="display:none;">

  <div style="font-size:13px;margin-bottom:4px;">
    銀行代碼
  </div>

  <input
    type="text"
    inputmode="numeric"
    maxlength="3"
    class="second-payment-bank-code"
    value="${escapeHtml(
  o.second_payment_bank_code ||
  defaultBankPayment.bank_code ||
  ""
)}"
    placeholder="請輸入三位數銀行代碼"
    style="width:100%;box-sizing:border-box;margin-bottom:8px;"
  >

  <div style="font-size:13px;margin-bottom:4px;">
    銀行帳號
  </div>

  <input
    type="text"
    inputmode="numeric"
    class="second-payment-bank-account"
    value="${escapeHtml(
  o.second_payment_bank_account ||
  defaultBankPayment.bank_account ||
  ""
)}"
    placeholder="請輸入銀行帳號"
    style="width:100%;box-sizing:border-box;"
  >

</div>


<!-- 自訂補款資訊 -->
<div class="second-payment-custom-fields" style="display:none;">

  <div style="font-size:13px;margin-bottom:4px;">
    自訂補款資訊
  </div>

  <textarea
    class="second-payment-custom-info"
    rows="3"
    placeholder="請輸入補款資訊"
    style="width:100%;box-sizing:border-box;resize:vertical;"
  >${escapeHtml(
    o.second_payment_method === "custom"
      ? (o.second_payment_info || "")
      : ""
  )}</textarea>

</div>
  <button
    type="button"
    class="save-second-payment-method"
    style="
      margin-top:8px;
      background:#a77b55;
      color:white;
      border:none;
      padding:8px 12px;
      border-radius:8px;
      cursor:pointer;
    "
  >
    儲存補款方式
  </button>

</div>

${
  money.refundAmount > 0
    ? `
      <div style="margin-top:6px;color:#2563eb;font-weight:bold;">
        應退款：$${money.refundAmount}
      </div>
    `
    : ""
}
</section>
<section class="v2-panel v2-wide v21-note"><h4>訂單備註</h4>
<div>
    
    <input type="text"
      value="${escapeHtml(o.note || "")}"
      style="width:100%"
      onchange="updateNote('${o.id}', this.value)">
  </div>
</section>
<section class="v2-panel v2-contact"><h4>客人與訂單資料</h4>
<b>訂單編號：</b>${escapeHtml(o.order_number || "-")}<br>
<b>系統ID：</b>${escapeHtml(o.id || "-")}<br>
<b>本名：</b>${escapeHtml(o.customer_name || "-")}<br>
<b>電話：</b>${escapeHtml(o.phone || "-")}<br>
<b>Email：</b>${escapeHtml(o.email || "-")}<br>
<b>社群名字：</b>${escapeHtml(o.community_name || "-")}<br>
<b>聯繫方式：</b>${escapeHtml(o.contact_method || "-")}<br>
<b>聯繫帳號：</b>${escapeHtml(o.contact_account || "-")}<br>
<b>預計匯款時間：</b>${escapeHtml(o.expected_remit_time || "-")}<br>
<b>時間：</b>${new Date(o.created_at).toLocaleString()}<br><br>
</section>
<section class="v2-panel v2-shipping"><h4>配送資料</h4>
<b>運送方式：</b>${escapeHtml(o.shipping_method || "-")}<br>
${
  o.shipping_method === "交貨便"
    ? `
    <b>收件本名：</b>${escapeHtml(o.receiver_name || "-")}<br>
<b>收件電話：</b>${escapeHtml(o.receiver_phone || "-")}<br>
<b>7-11 門市：</b>${escapeHtml(o.store_name || "-")}<br>
<b>7-11 店號：</b>${escapeHtml(o.store_code || "-")}<br><br>
    `
    : "<br>"
}
</section>
<section class="v2-panel v2-wide v21-notices"><h4>通知管理</h4><div class="v21-notice-grid"><section class="v2-panel v2-notice"><h4>可下單通知</h4>
<b>下單連結：</b>
<input type="text"
  value="${escapeHtml(o.order_purchase_url || "")}"
  placeholder="貼上這筆訂單要給客人的下單連結"
  style="width:100%;margin:6px 0 10px 0;"
  
onchange="updateOrderPurchaseUrl('${o.id}', this.value)">
<br>


<div style="font-size:13px;margin-bottom:8px;">
    收件信箱：${escapeHtml(o.email || "未填寫")}
  </div>

<div
  id="purchase-notice-status-${o.id}"
  style="font-size:13px;margin-bottom:10px;"
>
  通知狀態：
  ${
    o.purchase_notice_sent_at
      ? `<span style="color:#16a34a;">
           ✅ 已發送
           ${new Date(o.purchase_notice_sent_at).toLocaleString("zh-TW")}
         </span>`
      : `<span style="color:#ea580c;">尚未發送</span>`
  }
</div>

 <button
  type="button"
  data-notice-id="${o.id}"
  onclick="sendPurchaseNotice('${o.id}')"
    style="
      background:#ec4899;
      color:white;
      border:none;
      padding:8px 14px;
      border-radius:8px;
      cursor:pointer;
      font-weight:bold;
    "
  >
    📧 發送可下單通知
  </button>

  
<div style="margin-top:10px;">

  <button
    type="button"
    onclick="loadPurchaseNoticeLogs('${o.id}')"
    style="
      background:white;
      color:#be185d;
      border:1px solid #f9c9dc;
      padding:7px 12px;
      border-radius:8px;
      cursor:pointer;
      font-weight:bold;
    "
  >
    📜 查看通知紀錄
  </button>

  <div
    id="purchase-notice-logs-${o.id}"
    style="
      display:none;
      margin-top:10px;
      padding:10px;
      background:white;
      border:1px solid #fbcfe8;
      border-radius:8px;
    "
  ></div>

</div>
</section>
<section class="v2-panel v2-notice"><h4>補款通知</h4>
<div style="font-size:13px;margin-bottom:6px;">
    收件信箱：${escapeHtml(o.email || "未填寫")}
  </div>

  <div style="font-size:13px;margin-bottom:6px;">
    待補款金額：
    <b style="color:#be185d;">
      NT$ ${Number(o.second_payment_amount || 0).toLocaleString("zh-TW")}
    </b>
  </div>

<div
  id="payment-notice-status-${o.id}"
  style="font-size:13px;margin-bottom:10px;"
>
  通知狀態：
  ${
    o.payment_notice_sent_at
      ? `<span style="color:#16a34a;">
           ✅ 已發送
           ${new Date(o.payment_notice_sent_at).toLocaleString("zh-TW")}
         </span>`
      : `<span style="color:#ea580c;">尚未發送</span>`
  }
</div>

  <button
    type="button"
    data-payment-notice-id="${o.id}"
    onclick="sendPaymentNotice('${o.id}')"
    style="
      background:#ec4899;
      color:white;
      border:none;
      padding:8px 14px;
      border-radius:8px;
      cursor:pointer;
      font-weight:bold;
    "
  >
    📧 發送補款通知
  </button>
</section>
</div></section>
${
  o.order_event_registrations?.length > 0
  ? `
    <div class="v21-event" style="
      margin:12px 0;
      padding:12px;
      border:1px solid #f5c6d8;
      border-radius:10px;
      background:#fff4f8;
    ">

      <div style="
        font-weight:bold;
        color:#be185d;
        margin-bottom:10px;
      ">
        🎫 活動登記資料
      </div>

      ${o.order_event_registrations.map(r => `
        <div style="margin-bottom:6px;">
          ${escapeHtml(r.product_name)}
        </div>
      `).join("")}

      <button
        type="button"
        onclick="loadEventRegistrations('${o.id}')"
        style="
          background:#ec4899;
          color:white;
          border:none;
          padding:7px 12px;
          border-radius:6px;
          cursor:pointer;
          margin-top:8px;
        "
      >
        查看／收合護照資料
      </button>

      <div
        id="event-registration-${o.id}"
        style="display:none;margin-top:10px;"
      ></div>

    </div>
  `
  : ""
}
<section class="v2-panel v2-wide v2-operations"><h4>操作紀錄</h4>
          <div style="margin-top:10px;font-size:12px;color:#6b7280;">
  <button onclick="loadLogs('${o.id}')"
    style="margin-bottom:6px;">
    📜 查看歷史紀錄
  </button>

  <div id="logs-${o.id}"
  style="background:#f9fafb;padding:8px;border-radius:6px;display:none;">
</div>
</div>

        <button onclick="resetOrder('${o.id}')"
  style="background:#ef4444;color:white;border:none;padding:6px 10px;border-radius:6px;margin-bottom:10px;">
  🔄 回復整筆訂單
</button><br>

</section>
</div>
</div>
    `

// ==========================================
// 補款方式設定
// ==========================================

const paymentMethodEl = div.querySelector(".second-payment-method")

const ecpayFields = div.querySelector(".second-payment-ecpay-fields")
const bankFields = div.querySelector(".second-payment-bank-fields")
const customFields = div.querySelector(".second-payment-custom-fields")

const ecpayUrlEl = div.querySelector(".second-payment-ecpay-url")
const bankCodeEl = div.querySelector(".second-payment-bank-code")
const bankAccountEl = div.querySelector(".second-payment-bank-account")
const customInfoEl = div.querySelector(".second-payment-custom-info")

const savePaymentMethodBtn = div.querySelector(".save-second-payment-method")


if(paymentMethodEl && savePaymentMethodBtn){

  // ======================================
  // 切換付款方式及顯示欄位
  // ======================================

  const renderPaymentFields = ()=>{

    const method = paymentMethodEl.value

    ecpayFields.style.display =
      method === "ecpay" ? "block" : "none"

    bankFields.style.display =
      method === "bank" ? "block" : "none"

    customFields.style.display =
      method === "custom" ? "block" : "none"

  }

  renderPaymentFields()

  paymentMethodEl.addEventListener(
    "change",
    renderPaymentFields
  )


  // ======================================
  // 儲存補款設定
  // ======================================

  savePaymentMethodBtn.addEventListener("click", async ()=>{

    const method = paymentMethodEl.value

    const updateData = {

      second_payment_method: method,
      second_payment_info: null,
      second_payment_bank_code: null,
      second_payment_bank_account: null

    }


    // 綠界金流
    if(method === "ecpay"){

      const url = ecpayUrlEl.value.trim()

      try{

        const parsedUrl = new URL(url)

        if(
          parsedUrl.protocol !== "https:" ||
          !["p.ecpay.com.tw", "ecpay.com.tw"].includes(
            parsedUrl.hostname
          )
        ){

          throw new Error("付款連結格式錯誤")

        }

      }catch{

        alert("請輸入正確的綠界付款連結")
        return

      }

      updateData.second_payment_info = url

    }


    // 銀行轉帳
    if(method === "bank"){

      const bankCode = bankCodeEl.value.trim()
      const bankAccount = bankAccountEl.value.trim()

      if(!/^\d{3}$/.test(bankCode)){

        alert("請輸入三位數銀行代碼")
        return

      }

      if(!/^\d+$/.test(bankAccount)){

        alert("請輸入正確的銀行帳號，僅限數字")
        return

      }

      updateData.second_payment_bank_code = bankCode
      updateData.second_payment_bank_account = bankAccount

    }


    // 自訂補款方式
    if(method === "custom"){

      const customInfo = customInfoEl.value.trim()

      if(!customInfo){

        alert("請輸入自訂補款資訊")
        return

      }

      updateData.second_payment_info = customInfo

    }


    // 鎖定欄位
    const controls = [

      paymentMethodEl,
      ecpayUrlEl,
      bankCodeEl,
      bankAccountEl,
      customInfoEl,
      savePaymentMethodBtn

    ]

    controls.forEach(el => el.disabled = true)

    savePaymentMethodBtn.textContent = "儲存中..."


    try{

      const { data, error } = await supabase
        .from("orders")
        .update(updateData)
        .eq("id", o.id)
        .select("id")
        .single()

      if(error || !data){

        throw error || new Error("找不到訂單")

      }

      Object.assign(o, updateData)

      alert("補款方式已成功儲存")

    }catch(error){

      console.error("補款方式更新失敗", error)

      alert("補款方式更新失敗")

    }finally{

      controls.forEach(el => el.disabled = false)

      savePaymentMethodBtn.textContent = "儲存補款方式"

    }

  })

}

const toggleEl = div.querySelector(".toggle-btn")
if(toggleEl){
  toggleEl.addEventListener("click", ()=>{
    toggleDetail(o.id)
  })
}

div.querySelectorAll(".status-btn").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    updateItemStatus(
      btn.dataset.itemId,
      btn.dataset.status
    )
  })
})

div.querySelectorAll(".admin-status-select").forEach(sel=>{
  sel.addEventListener("change", ()=>{
    updateAdminStatus(sel.dataset.id, sel.value)
  })
})
    // ⭐ 分類
   const s = statusText

if(s.includes("已取消")){
  cancelledBox.appendChild(div)
  cancelledCount++
}
else if(s.includes("新訂單") || s.includes("部分已購買")){
  newBox.appendChild(div)
  newCount++
}
else if(s.includes("已下單") || s.includes("等待商品回台")){
  collectingBox.appendChild(div)
  collectingCount++
}
else if(s.includes("已回台") || s.includes("部分出貨")){
  shippingBox.appendChild(div)
  shippingCount++
}
else if(s.includes("已完成")){

  doneCount++

  if(showCompletedOrders){
    doneBox.appendChild(div)
  }
}
else {
  newBox.appendChild(div)
  newCount++
}

if(countNewEl) countNewEl.textContent = newCount
if(countCollectingEl) countCollectingEl.textContent = collectingCount
if(countShippingEl) countShippingEl.textContent = shippingCount
if(countDoneEl) countDoneEl.textContent = doneCount
if(countCancelledEl) countCancelledEl.textContent = cancelledCount

}

// ⭐ 更新待處理總覽數字
const overviewUnsetEl = document.getElementById("overview-unset")
const overviewCheckingEl = document.getElementById("overview-checking")
const overviewSecondPaymentUnpaidEl = document.getElementById("overview-second-payment-unpaid")
const overviewSecondPaymentSubmittedEl = document.getElementById("overview-second-payment-submitted")
const overviewArrivedEl = document.getElementById("overview-arrived")
const overviewCancelledItemEl = document.getElementById("overview-cancelled-item")

if(overviewUnsetEl) overviewUnsetEl.textContent = overviewUnsetCount
if(overviewCheckingEl) overviewCheckingEl.textContent = overviewCheckingCount
if(overviewSecondPaymentUnpaidEl) overviewSecondPaymentUnpaidEl.textContent = overviewSecondPaymentUnpaidCount
if(overviewSecondPaymentSubmittedEl) overviewSecondPaymentSubmittedEl.textContent = overviewSecondPaymentSubmittedCount
if(overviewArrivedEl) overviewArrivedEl.textContent = overviewArrivedCount
if(overviewCancelledItemEl) overviewCancelledItemEl.textContent = overviewCancelledItemCount

setOverviewLoading(false)

}

// ⭐ 已完成訂單 展開 / 收合
window.toggleCompletedOrders = function(){

  showCompletedOrders = !showCompletedOrders

  const btn = document.getElementById("toggleCompletedBtn")
  const doneBox = document.getElementById("order-done")

  if(showCompletedOrders){

    if(btn){
      btn.textContent = "▲ 收起已完成訂單"
    }

    loadOrders()

  }else{

    if(btn){
      btn.textContent = "▼ 查看已完成訂單"
    }

    if(doneBox){
      doneBox.innerHTML = ""
    }
  }
}

// ⭐ 展開
window.toggleDetail = function(id){
  const el = document.getElementById(`detail-${id}`)
  el.style.display = el.style.display === "none" ? "block" : "none"
}

// ⭐ 一鍵全部展開
window.expandAllOrders = function(){
  document.querySelectorAll(".order-detail").forEach(el => {
    el.style.display = "block"
  })
}

// ⭐ 一鍵全部收合
window.collapseAllOrders = function(){
  document.querySelectorAll(".order-detail").forEach(el => {
    el.style.display = "none"
  })
}

// ⭐ 更新狀態
window.updateStatus = async function(id, status){

  const { error } = await supabase
    .from("orders")
    .update({ status })
    .eq("id", id)

  if(error){
    console.error(error)
    alert("更新失敗")
    return
  }

  document.getElementById(`status-${id}`).innerText = status
}

// ⭐ 補款開關
window.updateSecondPayment = async function(id, value){

  const updateData = {
    need_second_payment: value,
    second_payment_status: value ? "unpaid" : "paid"
  }

  const { error } = await supabase
    .from("orders")
    .update(updateData)
    .eq("id", id)

  if(error){
    console.error(error)
    alert("二補開關更新失敗")
    return
  }

  alert("二補狀態已更新，畫面未重整，請手動F5查看")
}

// ⭐ 補款金額
window.updateSecondAmount = async function(id, value){

  const { error } = await supabase
    .from("orders")
    .update({ second_payment_amount: Number(value) })
    .eq("id", id)

  if(error){
    console.error(error)
    alert("補款金額更新失敗")
    return
  }

  alert("補款金額已更新，畫面未重整，請手動F5查看")
}



// ⭐ 商品取消（⭐獨立出來）
window.cancelItem = async function(itemId, orderId){

  console.log("取消 itemId:", itemId)

  if(!confirm("確定取消這個商品？")) return

  const { data, error } = await supabase
    .from("order_items")
    .update({ status: "cancelled" })
    .eq("id", itemId)
    .select()   // ⭐ 加這行（關鍵）

  console.log("update結果:", data)

  if(error){
    console.error(error)
    alert("取消失敗")
    return
  }

  if(!data || data.length === 0){
    alert("❌ 沒有更新成功（RLS或ID問題）")
    return
  }

  alert("已取消")

  const ok = await recalcOrder(orderId)

if(ok){
  alert("已取消商品，畫面未重整，請手動F5查看")
}
}

function getC2CBaseFee(amount){
  const total = Number(amount || 0)

  if(total <= 0){
    return 0
  }else if(total <= 1000){
    return 60
  }else if(total < 2000){
    return 70
  }else if(total <= 3000){
    return 80
  }else if(total <= 4000){
    return 90
  }else{
    return 100
  }
}

function calcC2CShippingFee(totalAmount, feeMode = "split"){
  const total = Number(totalAmount || 0)

  if(total <= 0) return 0

  if(feeMode === "cap100"){
    return getC2CBaseFee(Math.min(total, 5000))
  }

  let remaining = total
  let fee = 0

  while(remaining > 0){
    const chunk = Math.min(remaining, 5000)
    fee += getC2CBaseFee(chunk)
    remaining -= chunk
  }

  return fee
}

function getShippingFeeModeText(mode){
  return mode === "cap100" ? "最高100" : "分段累加"
}

function calcOrderMoney(order, items){
  const activeItems = items.filter(i => i.status !== "cancelled")

  const originalItemsTotal = activeItems.reduce((sum, i) => {
    return sum + Number(i.price || 0) * Number(i.quantity || 1)
  }, 0)

  const shippingFeeMode = order.shipping_fee_mode || "split"

const shippingFee = order.shipping_method === "交貨便"
  ? calcC2CShippingFee(originalItemsTotal, shippingFeeMode)
  : 0

  const isDepositOrder = !!order.is_deposit_order
  const needSecondPayment = !!order.need_second_payment

  const finalFullAmount = originalItemsTotal + shippingFee

  let firstCharge = 0
  let secondPaymentAmount = 0
  let refundAmount = 0
  let totalAmount = 0

if(isDepositOrder){
  firstCharge = Number(order.total_amount ?? 500)
  secondPaymentAmount = needSecondPayment
    ? Number(order.second_payment_amount ?? Math.max(finalFullAmount - firstCharge, 0))
    : 0
  refundAmount = Math.max(firstCharge - finalFullAmount, 0)
  totalAmount = firstCharge
}else{
    firstCharge = Number(order.total_amount || finalFullAmount)
    secondPaymentAmount = needSecondPayment
      ? Number(order.second_payment_amount || 0)
      : 0
    refundAmount = Number(order.refund_amount || 0)
    totalAmount = firstCharge
  }

  return {
    activeItems,
    originalItemsTotal,
    shippingFee,
    shippingFeeMode,
    firstCharge,
    totalAmount,
    finalFullAmount,
    secondPaymentAmount,
    refundAmount
  }
}

async function recalcOrder(orderId){

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select(`
      id,
      shipping_method,
      shipping_fee_mode,
      need_second_payment,
      is_deposit_order,
      total_amount,
      second_payment_amount,
      refund_amount
    `)
    .eq("id", orderId)
    .single()

  if(orderError || !order){
    console.error("recalc order fetch error:", orderError)
    return false
  }

  const { data: items, error: itemError } = await supabase
    .from("order_items")
    .select("price, quantity, status")
    .eq("order_id", orderId)

  if(itemError){
    console.error("recalc item fetch error:", itemError)
    return false
  }

  const activeItems = (items || []).filter(i => i.status !== "cancelled")

  const originalItemsTotal = activeItems.reduce((sum, i) => {
    return sum + Number(i.price || 0) * Number(i.quantity || 1)
  }, 0)

  const shippingFeeMode = order.shipping_fee_mode || "split"

  const shippingFee = order.shipping_method === "交貨便"
    ? calcC2CShippingFee(originalItemsTotal, shippingFeeMode)
    : 0

  const finalFullAmount = originalItemsTotal + shippingFee

  const alreadyPaid = Number(order.total_amount || 0)

  const needPayNow = Math.max(finalFullAmount - alreadyPaid, 0)
  const refundAmount = Math.max(alreadyPaid - finalFullAmount, 0)

  const updateData = {
    second_payment_amount: needPayNow,
    refund_amount: refundAmount,
    need_second_payment: needPayNow > 0,
    second_payment_status: needPayNow > 0 ? "unpaid" : "paid"
  }

  const { error: updateError } = await supabase
    .from("orders")
    .update(updateData)
    .eq("id", orderId)

  if(updateError){
    console.error("update total error:", updateError)
    return false
  }

  return true
}


function calcOrderStatus(items){

  const active = items.filter(i => i.status !== "cancelled")

  if(active.length === 0){
    return { text: "已取消", color:"#9ca3af" }
  }

  const total = active.length
  const ordered = active.filter(i=>i.status==="ordered").length
  const arrived = active.filter(i=>i.status==="arrived").length
  const shipped = active.filter(i=>i.status==="shipped").length

  if(shipped === total){
    return { text:"已完成寄送", color:"#22c55e" }
  }

  if(shipped > 0){
    return { text:"部分出貨", color:"#f59e0b" }
  }

  if(arrived === total){
    return { text:"已回台，等待出貨", color:"#3b82f6" }
  }

  if(arrived > 0){
    return { text:"等待商品回台", color:"#6366f1" }
  }

  if(ordered === total){
    return { text:"已下單（等待回台）", color:"#0ea5e9" }
  }

  if(ordered > 0){
    return { text:"部分已購買", color:"#06b6d4" }
  }

  return { text:"新訂單（未處理）", color:"#ef4444" }
}


// ⭐ 更新末五碼
window.updateLast5 = async function(id, value){

  const { error } = await supabase
    .from("orders")
    .update({ bank_last5: value })
    .eq("id", id)

  if(error){
    console.error(error)
  }
}

// ⭐ 更新備註
window.updateNote = async function(id, value){

  const { error } = await supabase
    .from("orders")
    .update({ note: value })
    .eq("id", id)

  if(error){
    console.error(error)
  }
}

window.updateOrderPurchaseUrl = async function(id, value){

  const url = String(value || "").trim()

  const { error } = await supabase
    .from("orders")
    .update({ order_purchase_url: url || null })
    .eq("id", id)

  if(error){
    console.error(error)
    alert("下單連結更新失敗")
    return
  }

  alert("下單連結已更新")
}

window.updateItemStatus = async function(itemId, newStatus){

  const { data: oldData, error: fetchError } = await supabase
    .from("order_items")
    .select("status, order_id")
    .eq("id", itemId)
    .single()

  if(fetchError){
    console.error(fetchError)
    return
  }

  const oldStatus = oldData.status || "pending"
  const orderId = oldData.order_id

  const { error } = await supabase
    .from("order_items")
    .update({ status: newStatus })
    .eq("id", itemId)

  if(error){
    console.error(error)
    alert("更新失敗")
    return
  }

  const { data: userData } = await supabase.auth.getUser()

  await supabase.from("order_item_logs").insert({
    order_id: orderId,
    item_id: itemId,
    old_status: oldStatus,
    new_status: newStatus,
    changed_by: userData.user?.id
  })

  alert("商品狀態已更新，畫面未重整，請手動F5查看最新結果")
}

window.updateAdminStatus = async function(id, status){
  console.log("更新狀態:", status)

  const { data, error } = await supabase
    .from("orders")
    .update({
      admin_status: status || null
    })
    .eq("id", id)
    .select()

  console.log("update結果:", data)

  if(error){
    console.error(error)
    alert("更新失敗")
    return
  }

  console.log("管理狀態已更新")
}

window.loadLogs = async function(orderId){

  const box = document.getElementById(`logs-${orderId}`)

  // ⭐ 1️⃣ 先判斷是否已開
  if(box.style.display === "block"){
    box.style.display = "none"
    return
  }

  // ⭐ 2️⃣ 再去抓資料
  const { data, error } = await supabase
    .from("order_item_logs")
    .select(`
      *,
      profiles:changed_by(name)
    `)
    .eq("order_id", orderId)
    .order("changed_at", { ascending: false })

  if(error){
    console.error(error)
    return
  }

  // ⭐ 3️⃣ 顯示
  box.style.display = "block"

  box.innerHTML = data.map(log=>{

    const name = log.profiles?.name || "未知"
    const color = getUserColor(name)

    return `
      <div style="margin-bottom:4px;">
        ${new Date(log.changed_at).toLocaleString()}：
        ${formatStatus(log.old_status)} → ${formatStatus(log.new_status)}
        <span style="color:${color};font-weight:bold;">
          （${escapeHtml(name)}）
        </span>
      </div>
    `
  }).join("")
}

window.resetOrder = async function(orderId){

  if(!confirm("確定要回復整筆訂單嗎？")) return

  const { error } = await supabase
    .from("order_items")
    .update({ status: "pending" })
    .eq("order_id", orderId)

  if(error){
    console.error(error)
    alert("回復失敗")
    return
  }
await recalcOrder(orderId)
alert("整筆訂單已回復，畫面未重整，請手動F5查看")
}

function formatStatus(s){
  return {
    pending: "未處理",
    ordered: "已購",
    arrived: "到台",
    shipped: "出貨",
    cancelled: "取消"
  }[s] || s
}

function getUserColor(name){
  return {
    "青": "#2563eb",   // 藍
    "媛媛": "#16a34a"    // 綠
  }[name] || "#6b7280"   // 預設灰
}

async function showUser(user){
  if(!user) return

  const { data } = await supabase
    .from("profiles")
    .select("name")
    .eq("id", user.id)
    .single()

  const name = data?.name || user.email
  const color = getUserColor(name)

  const el = document.getElementById("currentUser")
  if(el){
    el.textContent = `👤 ${name}`
    el.style.color = color
    el.style.fontWeight = "bold"
  }
}

window.loadOrders()

function formatSecondPaymentStatus(status){
  return {
    unpaid: "尚未補款",
    submitted: "已送出，等待確認",
    paid: "補款完成"
  }[status] || "尚未補款"
}

window.confirmSecondPayment = async function(orderId){

  const { data: order, error: fetchError } = await supabase
    .from("orders")
    .select("total_amount, second_payment_amount")
    .eq("id", orderId)
    .single()

  if(fetchError || !order){
    console.error(fetchError)
    alert("讀取訂單失敗")
    return
  }

  const currentTotal = Number(order.total_amount || 0)
  const secondAmount = Number(order.second_payment_amount || 0)

  const { error } = await supabase
    .from("orders")
    .update({
      total_amount: currentTotal + secondAmount,
      need_second_payment: false,
      second_payment_status: "paid",
      second_payment_confirmed_at: new Date().toISOString()
    })
    .eq("id", orderId)

  if(error){
    console.error(error)
    alert("確認補款失敗")
    return
  }

  alert("已確認補款完成，畫面未重整，請手動F5查看")
}

window.exportShippingList = async function(){

  // 1️⃣ 先抓所有訂單（照送單時間）
  const { data: orders, error: orderError } = await supabase
    .from("orders")
.select(`
  id,
  order_number,
  customer_name,
  phone,
  email,
  community_name,
  admin_status,
  need_second_payment,
  second_payment_status,
  second_payment_amount,
  second_payment_last5,
  second_payment_time,
  bank_last5,
  total_amount,
  expected_remit_time,
  shipping_method,
  receiver_name,
  receiver_phone,
  store_name,
  store_code,
  note,
  created_at
`)
    .order("created_at", { ascending: true })

  if(orderError){
    console.error(orderError)
    alert("訂單讀取失敗")
    return
  }

  // 2️⃣ 再抓所有待出貨商品
  const { data: items, error: itemError } = await supabase
    .from("order_items")
    .select(`
      id,
      order_id,
      product_name,
      variant_name,
      quantity,
      price,
      status
    `)
    .eq("status", "arrived")

  if(itemError){
    console.error(itemError)
    alert("商品讀取失敗")
    return
  }

  if(!orders || !items || items.length === 0){
    alert("目前沒有待出貨商品")
    return
  }

  // 3️⃣ 建立訂單對照表
  const orderMap = {}
  for(const o of orders){
    orderMap[o.id] = o
  }

  // 4️⃣ 組成匯出資料
const rows = items
  .filter(i => orderMap[i.order_id])
  .map(i => {
    const o = orderMap[i.order_id]

    const customerName = (o.customer_name || "").trim()
    const phone = (o.phone || "").trim()
    const email = (o.email || "").trim().toLowerCase()

    // ⭐ 分組key：優先用 電話+Email，其次電話，其次Email，最後才姓名
    const groupKey =
      phone && email ? `${phone}__${email}` :
      phone ? `phone__${phone}` :
      email ? `email__${email}` :
      `name__${customerName}`
const adminStatusText = {
  checking: "等待對帳",
  paid: "對帳完成",
  hold: "暫停處理"
}[o.admin_status] || "未設定"

const needSecondPayment =
  o.need_second_payment === true &&
  Number(o.second_payment_amount || 0) > 0

const secondPaymentDone =
  !needSecondPayment || String(o.second_payment_status || "").trim() === "paid"

const secondPaymentStatusText = {
  unpaid: "尚未補款",
  submitted: "已送出，等待確認",
  paid: "補款完成"
}[o.second_payment_status] || "尚未補款"

return {
  _groupKey: groupKey,
  _createdAt: o.created_at || "",

  "送單時間": new Date(o.created_at).toLocaleString(),
  "訂單編號": o.order_number || o.id,
  "客人姓名": customerName,
  "社群名字": o.community_name || "",

 "是否對帳完成": String(o.admin_status || "").trim() === "paid" ? "是" : "否",
  "管理狀態": adminStatusText,

  "是否已補款完成": secondPaymentDone ? "是" : "否",
  "補款狀態": needSecondPayment ? secondPaymentStatusText : "不需補款",
  "補款金額": needSecondPayment ? Number(o.second_payment_amount || 0) : 0,
  "補款末五碼": o.second_payment_last5 || "",
  "補款時間": o.second_payment_time || "",

  "原匯款末五碼": o.bank_last5 || "",
  "匯款金額": Number(o.total_amount || 0),
  "預計匯款時間": o.expected_remit_time || "",

  "電話": phone,
  "Email": email,
  "運送方式": o.shipping_method || "",
  "收件人": o.receiver_name || "",
  "收件電話": o.receiver_phone || "",
  "門市名稱": o.store_name || "",
  "店號": o.store_code || "",
  "商品名稱": i.product_name || "",
  "規格": i.variant_name || "",
  "數量": i.quantity || 0,
  "單價": i.price || 0,
  "訂單備註": o.note || ""
}
  })

  if(rows.length === 0){
    alert("目前沒有待出貨商品")
    return
  }

rows.sort((a, b) => {
  // 1️⃣ 先讓同客人排一起
  const keyCompare = a._groupKey.localeCompare(b._groupKey, "zh-Hant")
  if(keyCompare !== 0) return keyCompare

  // 2️⃣ 同客人內，再照送單時間早到晚
  const timeCompare = String(a._createdAt).localeCompare(String(b._createdAt))
  if(timeCompare !== 0) return timeCompare

  // 3️⃣ 同時間再用訂單編號補排序，避免順序飄
  return String(a["訂單編號"]).localeCompare(String(b["訂單編號"]))
})

  // 5️⃣ 轉 CSV
  const headers = Object.keys(rows[0]).filter(key => !key.startsWith("_"))

  const csv = [
    headers.join(","),
    ...rows.map(row =>
      headers.map(key => {
        const value = String(row[key] ?? "")
          .replaceAll('"', '""')
        return `"${value}"`
      }).join(",")
    )
  ].join("\n")

  // 6️⃣ 下載
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `待出貨清單_${new Date().toISOString().slice(0,10)}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

async function exportOrderItemsByStatus(status, fileLabel, includePaymentInfo = false){

  // 1️⃣ 抓所有訂單
  const { data: orders, error: orderError } = await supabase
    .from("orders")
.select(`
  id,
  order_number,
  customer_name,
  phone,
  email,
  community_name,
  bank_last5,
  total_amount,
  expected_remit_time,
  admin_status,
  shipping_method,
  note,
  created_at
`)
    .order("created_at", { ascending: true })

  if(orderError){
    console.error(orderError)
    alert("訂單讀取失敗")
    return
  }

  // 2️⃣ 只抓指定狀態商品
  const { data: items, error: itemError } = await supabase
    .from("order_items")
    .select(`
      id,
      order_id,
      product_name,
      variant_name,
      quantity,
      price,
      status
    `)
    .eq("status", status)
    .order("order_id", { ascending: true })

  if(itemError){
    console.error(itemError)
    alert("商品讀取失敗")
    return
  }

  if(!orders || !items || items.length === 0){
    alert(`目前沒有${fileLabel}商品`)
    return
  }

  // 3️⃣ 建立訂單對照表
  const orderMap = {}
  for(const o of orders){
    orderMap[o.id] = o
  }

  // 4️⃣ 組成匯出資料
  const rows = items
    .filter(i => orderMap[i.order_id])
    .map(i => {
      const o = orderMap[i.order_id]

      const customerName = (o.customer_name || "").trim()
      const phone = (o.phone || "").trim()
      const email = (o.email || "").trim().toLowerCase()

      const groupKey =
        phone && email ? `${phone}__${email}` :
        phone ? `phone__${phone}` :
        email ? `email__${email}` :
        `name__${customerName}`

const adminStatusText = {
  checking: "等待對帳",
  paid: "對帳完成",
  hold: "暫停處理"
}[o.admin_status] || "未設定"

const row = {
  _groupKey: groupKey,
  _createdAt: o.created_at || "",

  "送單時間": new Date(o.created_at).toLocaleString(),
  "訂單編號": o.order_number || o.id,
"客人姓名": customerName,
"社群名字": o.community_name || "",
"管理狀態": adminStatusText,
"電話": phone,
"Email": email,
"運送方式": o.shipping_method || "",
  "商品名稱": i.product_name || "",
  "規格": i.variant_name || "",
  "數量": i.quantity || 0,
  "單價": i.price || 0,
  "商品狀態": status === "ordered" ? "已購" : "已取消",
  "訂單備註": o.note || ""
}

if(includePaymentInfo){
  row["匯款末五碼"] = o.bank_last5 || ""
  row["匯款金額"] = Number(o.total_amount || 0)
  row["匯款時間"] = o.expected_remit_time || ""
}

return row
    })

  if(rows.length === 0){
    alert(`目前沒有${fileLabel}商品`)
    return
  }

  // 5️⃣ 排序：同客人排一起，再照送單時間
  rows.sort((a, b) => {
    const keyCompare = a._groupKey.localeCompare(b._groupKey, "zh-Hant")
    if(keyCompare !== 0) return keyCompare

    const timeCompare = String(a._createdAt).localeCompare(String(b._createdAt))
    if(timeCompare !== 0) return timeCompare

    return String(a["訂單編號"]).localeCompare(String(b["訂單編號"]))
  })

  // 6️⃣ 轉 CSV
  const headers = Object.keys(rows[0]).filter(key => !key.startsWith("_"))

  const csv = [
    headers.join(","),
    ...rows.map(row =>
      headers.map(key => {
        const value = String(row[key] ?? "").replaceAll('"', '""')
        return `"${value}"`
      }).join(",")
    )
  ].join("\n")

  // 7️⃣ 下載
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")

  a.href = url
  a.download = `${fileLabel}清單_${new Date().toISOString().slice(0,10)}.csv`

  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

window.exportPurchasedList = async function(){
  await exportOrderItemsByStatus("ordered", "已購", true)
}

window.exportCancelledList = async function(){
  await exportOrderItemsByStatus("cancelled", "已取消", true)
}

window.exportPendingManagementList = async function(){

  const { data: orders, error } = await supabase
    .from("orders")
    .select(`
      id,
      order_number,
      customer_name,
      phone,
      email,
      community_name,
      contact_method,
      contact_account,
      admin_status,
      need_second_payment,
      second_payment_status,
      second_payment_amount,
      second_payment_last5,
      second_payment_time,
      bank_last5,
      expected_remit_time,
      shipping_method,
      note,
      created_at
    `)
    .order("created_at", { ascending: true })

  if(error){
    console.error(error)
    alert("訂單讀取失敗")
    return
  }

  const rows = (orders || [])
    .filter(o => {
      const isAdminUnset = !o.admin_status
      const isChecking = o.admin_status === "checking"

      const needSecondPaymentUnpaid =
        o.need_second_payment === true &&
        Number(o.second_payment_amount || 0) > 0 &&
        o.second_payment_status !== "paid"

      return isAdminUnset || isChecking || needSecondPaymentUnpaid
    })
    .map(o => {

      const adminStatusText = {
        checking: "等待對帳",
        paid: "對帳完成",
        hold: "暫停處理"
      }[o.admin_status] || "未設定"

      const needSecondPaymentUnpaid =
        o.need_second_payment === true &&
        Number(o.second_payment_amount || 0) > 0 &&
        o.second_payment_status !== "paid"

      const pendingReasons = []

      if(!o.admin_status){
        pendingReasons.push("管理狀態未設定")
      }

      if(o.admin_status === "checking"){
        pendingReasons.push("等待對帳")
      }

      if(needSecondPaymentUnpaid){
        pendingReasons.push("需要補款未完成")
      }

      const secondPaymentStatusText = {
        unpaid: "尚未補款",
        submitted: "已送出，等待確認",
        paid: "補款完成"
      }[o.second_payment_status] || "尚未補款"

      return {
        _createdAt: o.created_at || "",

        "送單時間": new Date(o.created_at).toLocaleString(),
        "訂單編號": o.order_number || o.id,
        "待處理原因": pendingReasons.join(" / "),
        "管理狀態": adminStatusText,

        "客人姓名": o.customer_name || "",
        "電話": o.phone || "",
        "Email": o.email || "",
        "社群名字": o.community_name || "",
        "聯繫方式": o.contact_method || "",
        "聯繫帳號": o.contact_account || "",

        "原匯款末五碼": o.bank_last5 || "",
        "預計匯款時間": o.expected_remit_time || "",

        "是否需補款": o.need_second_payment ? "是" : "否",
        "補款金額": Number(o.second_payment_amount || 0),
        "補款狀態": secondPaymentStatusText,
        "補款末五碼": o.second_payment_last5 || "",
        "補款時間": o.second_payment_time || "",

        "運送方式": o.shipping_method || "",
        "訂單備註": o.note || ""
      }
    })

  if(rows.length === 0){
    alert("目前沒有待處理名單")
    return
  }

  rows.sort((a, b) => {
    return String(a._createdAt).localeCompare(String(b._createdAt))
  })

  const headers = Object.keys(rows[0]).filter(key => !key.startsWith("_"))

  const csv = [
    headers.join(","),
    ...rows.map(row =>
      headers.map(key => {
        const value = String(row[key] ?? "")
          .replaceAll('"', '""')
        return `"${value}"`
      }).join(",")
    )
  ].join("\n")

  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")

  a.href = url
  a.download = `待處理名單_${new Date().toISOString().slice(0,10)}.csv`

  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

window.filterPendingOverview = function(type){
  overviewFilter = type

  const statusFilter = document.getElementById("statusFilter")
  const adminStatusFilter = document.getElementById("adminStatusFilter")

  if(statusFilter){
    statusFilter.value = "all"
  }

  if(adminStatusFilter){
    adminStatusFilter.value = "all"
  }

  if(type === "unset" && adminStatusFilter){
    adminStatusFilter.value = "unset"
  }

  if(type === "checking" && adminStatusFilter){
    adminStatusFilter.value = "checking"
  }

  loadOrders()
}

function setOverviewLoading(isLoading){
  const overviewIds = [
    "overview-unset",
    "overview-checking",
    "overview-second-payment-unpaid",
    "overview-second-payment-submitted",
    "overview-arrived",
    "overview-cancelled-item"
  ]

  overviewIds.forEach(id => {
    const el = document.getElementById(id)
    if(!el) return

    if(isLoading){
      el.textContent = "..."
      el.classList.add("is-loading")
    }else{
      el.classList.remove("is-loading")
    }
  })

  const subtitle = document.querySelector(".pending-overview-subtitle")
  if(subtitle){
    subtitle.textContent = isLoading
      ? "統計中，請稍候..."
      : "點擊卡片可快速篩選訂單"
  }
}



window.sendPurchaseNotice = async function(orderId) {

  // =====================================
  // 1. 讀取訂單資料
  // =====================================

  const { data: order, error } = await supabase
    .from("orders")
    .select(`
      id,
      order_number,
      email,
      order_purchase_url,
      purchase_notice_sent_at
    `)
    .eq("id", orderId)
    .single();

  if (error || !order) {
    alert("讀取訂單失敗！");
    return;
  }

  if (!order.email) {
    alert("這筆訂單沒有 Email！");
    return;
  }

  if (!order.order_purchase_url) {
    alert("請先填寫下單連結！");
    return;
  }

  // =====================================
  // 2. 檢查是否已寄送
  // =====================================


if (order.purchase_notice_sent_at) {

  const resend = confirm(
    "💌 這筆訂單已經寄送過通知！\n\n" +
    "上次發送時間：" +
    new Date(order.purchase_notice_sent_at)
      .toLocaleString("zh-TW") +
    "\n\n由於商品可能分批抵台，" +
    "系統允許再次發送。\n\n" +
    "確定要再次通知客人嗎？"
  );

  if (!resend) return;
}


  // =====================================
  // 3. 發送前確認
  // =====================================

  const confirmed = confirm(
    `確定要發送可下單通知嗎？\n\n` +
    `訂單：${order.order_number}\n` +
    `收件信箱：${order.email}\n` +
    `下單連結：${order.order_purchase_url}\n\n` +
    `寄件者：ThaiBuy 泰國代購`
  );

  if (!confirmed) return;

  // =====================================
  // 4. 呼叫 Supabase Edge Function
  // =====================================

  const button = document.querySelector(
    `button[data-notice-id="${orderId}"]`
  );

  if (button) {
    button.disabled = true;
    button.textContent = "⏳ 寄送中...";
  }

  try {

    const { data, error: sendError } =
      await supabase.functions.invoke(
        "send-purchase-notice",
        {
          body: {
            orderId: orderId
          }
        }
      );

    
if (sendError) {

  console.error("寄信失敗：", sendError);

  let message = sendError.message || "未知錯誤";

  try {
    if (sendError.context instanceof Response) {
      const result = await sendError.context.clone().json();
      message = result.error || result.message || message;
    }
  } catch (e) {
    console.warn("無法解析錯誤回應", e);
  }

  alert("❌ Email 寄送失敗：\n" + message);
  return;
}


    if (!data || data.success !== true) {
      alert(
        "❌ 寄送失敗：" +
        (data?.error || "未知錯誤")
      );
      return;
    }

    // =====================================
    // 5. 寄送成功
    // =====================================

    if (data.warning) {
      alert("⚠️ " + data.warning);
    } else {
      alert("💗 ThaiBuy 可下單通知已成功送出！");
    }

  // 只更新這筆訂單的可下單通知狀態
await refreshOrderNoticeStatus(orderId, "purchase");

  } catch (err) {

    console.error("Email 通知錯誤：", err);

    alert(
      "❌ 寄送時發生錯誤，請先確認寄送紀錄，避免重複寄信。"
    );

  } finally {

    if (button) {
      button.disabled = false;
      button.textContent = "📧 發送可下單通知";
    }

  }

};



//
// 💌 ThaiBuy Email 通知歷史紀錄
//

window.loadPurchaseNoticeLogs = async function(orderId) {

  const box = document.getElementById(
    `purchase-notice-logs-${orderId}`
  );

  if (!box) return;

  if (box.style.display === "block") {
    box.style.display = "none";
    return;
  }

  box.style.display = "block";
  box.textContent = "⏳ 讀取通知紀錄中...";

  try {

    const { data, error } =
      await supabase.functions.invoke(
        "send-purchase-notice",
        {
          body: {
            action: "history",
            orderId: orderId
          }
        }
      );

    if (error) throw error;

    if (!data || data.success !== true) {
      throw new Error(
        data?.error || "讀取通知紀錄失敗"
      );
    }

    const logs = data.logs || [];

    if (logs.length === 0) {
      box.textContent = "目前沒有歷史通知紀錄";
      return;
    }

    let html = `
      <div style="
        font-weight:bold;
        color:#be185d;
        margin-bottom:10px;
      ">
        💌 共發送 ${logs.length} 次
      </div>
    `;

    logs.forEach((log, index) => {

      const date = new Date(
        log.sent_at
      ).toLocaleString("zh-TW");

      const number = logs.length - index;

      html += `
        <div style="
          padding:10px 0;
          border-bottom:1px solid #fce7f3;
          font-size:13px;
          line-height:1.8;
        ">
          <div style="font-weight:bold;">
            ✅ 第 ${number} 次通知
          </div>

          <div>
            發送時間：${escapeHtml(date)}
          </div>

          <div>
            收件信箱：
            ${escapeHtml(log.recipient_email)}
          </div>

          <div style="color:#16a34a;">
            狀態：已送出
          </div>
        </div>
      `;
    });

    box.innerHTML = html;

  } catch (err) {

    console.error("通知歷史讀取失敗：", err);
    box.textContent = "❌ 無法讀取通知紀錄";

  }

};

// ==========================================
// ThaiBuy 補款 Email 通知
// ==========================================

window.sendPaymentNotice = async function(orderId) {

  // 1. 讀取訂單
  const { data: order, error } = await supabase
    .from("orders")
    .select(`
      id,
      order_number,
      email,
      need_second_payment,
      second_payment_amount,
      second_payment_status,
      payment_notice_sent_at
    `)
    .eq("id", orderId)
    .single();

  if (error || !order) {
    alert("❌ 讀取訂單失敗");
    return;
  }

  if (!order.email) {
    alert("❌ 這筆訂單沒有 Email");
    return;
  }

  // 2. 檢查補款狀態
  const amount = Number(order.second_payment_amount || 0);

  if (!order.need_second_payment || amount <= 0) {
    alert("❌ 這筆訂單目前不需要補款");
    return;
  }

const paymentStatus = String(
  order.second_payment_status || "unpaid"
).trim();

if (paymentStatus !== "unpaid") {
  alert("❌ 這筆訂單不是尚未補款狀態");
  return;
}

  // 3. 已寄送過的提醒
  if (order.payment_notice_sent_at) {

    const resend = confirm(
      "這筆訂單已經發送過補款通知。\n\n" +
      "上次發送時間：" +
      new Date(order.payment_notice_sent_at)
        .toLocaleString("zh-TW") +
      "\n\n確定要再次提醒客人嗎？"
    );

    if (!resend) return;
  }

  // 4. 發送前確認
  const confirmed = confirm(
    "確定要發送補款通知嗎？\n\n" +
    "訂單：" + (order.order_number || order.id) + "\n" +
    "收件信箱：" + order.email + "\n" +
    "待補款金額：NT$ " + amount.toLocaleString("zh-TW") +
    "\n\n客人將收到 ThaiBuy 訂單查詢頁連結。"
  );

  if (!confirmed) return;

  // 5. 鎖定按鈕
  const button = document.querySelector(
    `button[data-payment-notice-id="${orderId}"]`
  );

  if (button) {
    button.disabled = true;
    button.textContent = "⏳ 寄送中...";
  }

  // 6. 呼叫 Supabase Edge Function
  try {

    const { data, error: sendError } =
      await supabase.functions.invoke(
        "send-purchase-notice",
        {
          body: {
            action: "payment",
            orderId: orderId
          }
        }
      );

    if (sendError) {

      let message = sendError.message || "未知錯誤";

      try {
        if (sendError.context instanceof Response) {
          const result = await sendError.context.clone().json();

          message =
            result.error ||
            result.message ||
            message;
        }
      } catch (e) {
        console.warn("無法解析錯誤回應", e);
      }

      throw new Error(message);
    }

    if (!data || data.success !== true) {
      throw new Error(data?.error || "寄送失敗");
    }

    // 7. 寄送成功
    if (data.warning) {
      alert("⚠️ " + data.warning);
    } else {
      alert("💗 ThaiBuy 補款通知已成功送出！");
    }

    await refreshOrderNoticeStatus(orderId, "payment");

  } catch (err) {

    console.error("補款通知錯誤：", err);

    alert(
      "❌ 補款通知發送失敗：" +
      (err.message || "未知錯誤") +
      "\n\n若寄送結果不明，請先確認 Gmail 寄件備份，避免重複寄信。"
    );

  } finally {

    if (button) {
      button.disabled = false;
      button.textContent = "📧 發送補款通知";
    }

  }

};

// ==========================================
// 寄信成功後，只更新單筆訂單通知狀態
// 不重新整理整個訂單列表
// ==========================================

async function refreshOrderNoticeStatus(orderId, type) {

  const { data: order, error } = await supabase
    .from("orders")
    .select(`
      purchase_notice_sent_at,
      payment_notice_sent_at
    `)
    .eq("id", orderId)
    .single();

  if (error || !order) {
    console.error("更新通知顯示失敗：", error);
    return;
  }

  const isPayment = type === "payment";

  const elementId = isPayment
    ? `payment-notice-status-${orderId}`
    : `purchase-notice-status-${orderId}`;

  const sentAt = isPayment
    ? order.payment_notice_sent_at
    : order.purchase_notice_sent_at;

  const box = document.getElementById(elementId);

  if (!box) return;

  if (sentAt) {

    const date = new Date(sentAt)
      .toLocaleString("zh-TW");

    box.innerHTML = `
      通知狀態：
      <span style="color:#16a34a;">
        ✅ 已發送 ${escapeHtml(date)}
      </span>
    `;

  } else {

    box.innerHTML = `
      通知狀態：
      <span style="color:#ea580c;">
        尚未發送
      </span>
    `;

  }
}

// ======================================
// 活動登記：查看護照資料
// ======================================

window.loadEventRegistrations = async function(orderId){

  const box = document.getElementById(
    `event-registration-${orderId}`
  )

  if(!box) return

  if(box.style.display === "block"){
    box.style.display = "none"
    box.innerHTML = ""
    return
  }

  box.style.display = "block"
  box.textContent = "讀取中..."

  const { data, error } = await supabase
    .from("order_event_registrations")
    .select(`
      product_name,
      passport_name,
      passport_number,
      created_at
    `)
    .eq("order_id", orderId)
    .order("created_at", { ascending: true })

  if(box.style.display !== "block") return

  if(error){
    box.textContent = "活動登記資料讀取失敗"
    return
  }

  if(!data || data.length === 0){
    box.textContent = "目前沒有活動登記資料"
    return
  }

  box.innerHTML = data.map(r => `
    <div style="
      background:white;
      padding:10px;
      border-radius:8px;
      border:1px solid #fbcfe8;
      margin-bottom:8px;
      line-height:1.8;
    ">

      <div style="
        font-weight:bold;
        color:#be185d;
      ">
        ${escapeHtml(r.product_name)}
      </div>

      <div>
        護照英文姓名：
        <b>${escapeHtml(r.passport_name)}</b>
      </div>

      <div>
        護照號碼：
        <b>${escapeHtml(r.passport_number)}</b>
      </div>

      <div style="
        font-size:12px;
        color:#6b7280;
      ">
        登記時間：
        ${new Date(r.created_at).toLocaleString("zh-TW")}
      </div>

    </div>
  `).join("")
}