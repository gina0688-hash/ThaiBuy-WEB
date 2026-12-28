import { supabase } from "./supabase.js"

const SECOND_PAYMENT_URL = "https://p.ecpay.com.tw/7667E3E"

const queryOrderNumber = document.getElementById("queryOrderNumber")
const queryEmail = document.getElementById("queryEmail")
const queryPhone = document.getElementById("queryPhone")
const queryBtn = document.getElementById("queryBtn")
const queryResult = document.getElementById("queryResult")

queryBtn.addEventListener("click", handleQuery)

queryEmail.addEventListener("keydown", (e) => {
  if(e.key === "Enter") handleQuery()
})

queryPhone.addEventListener("keydown", (e) => {
  if(e.key === "Enter") handleQuery()
})

async function handleQuery(){
  const orderNumber = queryOrderNumber.value.trim().toUpperCase()
  const email = queryEmail.value.trim().toLowerCase()
  const phone = normalizePhone(queryPhone.value)

  const hasOrderNumber = !!orderNumber
  const hasEmail = !!email
  const hasPhone = !!phone

  // 1. 完全沒填
  if(!hasOrderNumber && !hasEmail && !hasPhone){
    alert("請輸入查詢資訊。\n只能使用「訂單編號」或「Email + 電話」其中一種方式查詢。")
    renderEmpty(
      "請輸入查詢資訊",
      "請輸入訂單編號，或同時輸入下單時填寫的 Email 與電話才能查詢。"
    )
    return
  }

  // 2. 訂單編號不能和 Email / 電話一起填
  if(hasOrderNumber && (hasEmail || hasPhone)){
    alert("查詢方式只能擇一。\n請只輸入訂單編號，或只輸入 Email + 電話。")
    renderEmpty(
      "查詢格式錯誤",
      "請勿同時輸入訂單編號與 Email / 電話。請改用其中一種方式查詢。"
    )
    return
  }

  // 3. 只填 Email 或只填電話，不行
  if(!hasOrderNumber && (hasEmail !== hasPhone)){
    alert("若使用 Email / 電話查詢，請兩個欄位都要填寫。")
    renderEmpty(
      "查詢資訊不足",
      "若不用訂單編號查詢，請同時輸入 Email 與電話。"
    )
    return
  }

  queryBtn.disabled = true
  queryBtn.textContent = "查詢中..."

  try{
    const { data, error } = await supabase.rpc("query_orders_for_customer", {
      p_order_number: orderNumber || null,
      p_email: email || null,
      p_phone: phone || null
    })

    if(error){
      console.error("rpc query error:", error)
      renderError("訂單查詢失敗，請稍後再試")
      return
    }

    const orders = data || []

    if(orders.length === 0){
      alert("查無訂單資料。\n如果確認已有下單但找不到資料，請聯繫客服人員。")
      renderEmpty("查無訂單資料", "如果確認已有下單但找不到資料，請聯繫客服人員。")
      return
    }

   renderOrders(orders, hasEmail && hasPhone)

  }catch(err){
    console.error(err)
    renderError("查詢失敗，請稍後再試")
  }finally{
    queryBtn.disabled = false
    queryBtn.textContent = "查詢訂單"
  }
}

function renderOrders(orders, showCustomerSummary = false){

  let customerSummaryHtml = ""

  if(showCustomerSummary){

    const validOrders = orders.filter(order => {
      const items = order.items || []
      return items.some(item => item.status !== "cancelled")
    })

   const totalOrders = validOrders.length

const paidOrders = validOrders.filter(order =>
  order.admin_status === "paid"
)

const totalSpent = paidOrders.reduce((sum, order) => {
      const items = order.items || []
      const money = calcOrderMoney(order, items)

      let paidAmount = Number(money.totalAmount || 0)

      // 二補已確認付款才算進實際消費
      if(
        order.need_second_payment &&
        order.second_payment_status === "paid"
      ){
        paidAmount += Number(
          order.second_payment_amount ||
          money.secondPaymentAmount ||
          0
        )
      }

      // 扣除退款
      paidAmount -= Number(
        order.refund_amount ||
        money.refundAmount ||
        0
      )

      return sum + Math.max(paidAmount, 0)
    }, 0)

    customerSummaryHtml = `
      <div style="
        background:linear-gradient(135deg,#fff7ef,#fff);
        border:1px solid #f1dac8;
        border-radius:20px;
        padding:18px 20px;
        margin-bottom:20px;
      ">
        <div style="
          font-size:17px;
          font-weight:800;
          color:#4f433c;
          margin-bottom:14px;
        ">
          👤 我的購買紀錄
        </div>

        <div style="
          display:grid;
          grid-template-columns:repeat(2,minmax(0,1fr));
          gap:12px;
        ">
          <div style="
            background:#fff;
            border:1px solid #f3e5da;
            border-radius:14px;
            padding:14px;
          ">
            <div style="font-size:13px;color:#8b776a;">
              累積訂單
            </div>

            <div style="
              margin-top:5px;
              font-size:22px;
              font-weight:800;
              color:#3f352f;
            ">
              ${totalOrders} 筆
            </div>
          </div>

          <div style="
            background:#fff;
            border:1px solid #f3e5da;
            border-radius:14px;
            padding:14px;
          ">
            <div style="font-size:13px;color:#8b776a;">
              累積消費
            </div>

            <div style="
              margin-top:5px;
              font-size:22px;
              font-weight:800;
              color:#d86b27;
            ">
              $${totalSpent.toLocaleString()}
            </div>
          </div>
        </div>
      </div>
    `
  }

  queryResult.innerHTML =
    customerSummaryHtml +
    orders.map(order => {
    const items = order.items || []
    const status = calcOrderStatus(items)
    const money = calcOrderMoney(order, items)

    return `
      <div style="
        background:linear-gradient(180deg,#fffdfb 0%, #fff8f3 100%);
        border:1px solid #f1dac8;
        border-radius:22px;
        padding:20px;
        margin-bottom:16px;
        box-shadow:0 8px 18px rgba(0,0,0,0.04);
      ">
        <div style="
          display:flex;
          justify-content:space-between;
          align-items:flex-start;
          gap:14px;
          flex-wrap:wrap;
          margin-bottom:14px;
        ">
          <div>
            <div style="font-size:20px;font-weight:800;color:#3f352f;">
              訂單編號：${escapeHtml(order.order_number || order.id)}
            </div>
            <div style="margin-top:6px;font-size:14px;color:#7a6558;line-height:1.8;">
              下單時間：${formatDateTime(order.created_at)}<br>
              聯絡人：${escapeHtml(order.customer_name || "-")}<br>
              Email：${escapeHtml(order.email || "-")}<br>
              電話：${escapeHtml(order.phone || "-")}<br>
            匯款末五碼：${escapeHtml(order.bank_last5 || "-")}
            </div>
          </div>

          <div style="text-align:right;">
            <div style="
              display:inline-block;
              padding:8px 14px;
              border-radius:999px;
              font-weight:800;
              font-size:14px;
              color:#fff;
              background:${status.color};
            ">
              ${status.text}
            </div>

            <div style="margin-top:8px;font-size:13px;color:#7a6558;">
              ${formatAdminStatus(order.admin_status)}
            </div>
          </div>
        </div>

        ${
          order.order_purchase_url
          ? `
            <div style="
              margin-bottom:14px;
              background:#fff7ed;
              border:1px solid #fed7aa;
              border-radius:16px;
              padding:14px;
              color:#9a3412;
              line-height:1.8;
            ">
              <div style="font-weight:800;margin-bottom:6px;">
                🛒 賣貨便下單連結
              </div>

              <div style="font-size:14px;margin-bottom:10px;">
                請依照此筆訂單提供的連結完成下單。
              </div>

              <a href="${escapeHtml(order.order_purchase_url)}"
                target="_blank"
                rel="noopener noreferrer"
                style="
                  display:inline-block;
                  background:linear-gradient(135deg,#ffb36b,#ff8b3d);
                  color:white;
                  text-decoration:none;
                  font-weight:800;
                  padding:10px 16px;
                  border-radius:999px;
                ">
                前往下單
              </a>
            </div>
          `
          : ""
        }


        <div style="
          display:grid;
          grid-template-columns:repeat(auto-fit,minmax(180px,1fr));
          gap:10px;
          margin-bottom:16px;
        ">
          <div style="background:#fff;border:1px solid #f3e5da;border-radius:16px;padding:14px;">
            <div style="font-size:13px;color:#8b776a;">商品原價合計</div>
            <div style="margin-top:6px;font-size:20px;font-weight:800;color:#3f352f;">
              $${money.originalItemsTotal}
            </div>
          </div>


          
          <div style="background:#fff;border:1px solid #f3e5da;border-radius:16px;padding:14px;">
            <div style="font-size:13px;color:#8b776a;">運費</div>
            <div style="margin-top:6px;font-size:20px;font-weight:800;color:#3f352f;">
              $${money.shippingFee}
            </div>
          </div>

          <div style="background:#fff;border:1px solid #f3e5da;border-radius:16px;padding:14px;">
            <div style="font-size:13px;color:#8b776a;">目前已收</div>
            <div style="margin-top:6px;font-size:20px;font-weight:800;color:#2563eb;">
              $${money.totalAmount}
            </div>
          </div>

          <div style="background:#fff;border:1px solid #f3e5da;border-radius:16px;padding:14px;">
            <div style="font-size:13px;color:#8b776a;">商品件數</div>
            <div style="margin-top:6px;font-size:20px;font-weight:800;color:#3f352f;">
              ${items.length} 項
            </div>
          </div>
        </div>

      ${
  order.need_second_payment && Number(order.second_payment_amount || money.secondPaymentAmount || 0) > 0
  ? `
    <div style="
      margin-bottom:14px;
      background:#fff7ed;
      border:1px solid #fed7aa;
      border-radius:16px;
      padding:14px;
      color:#9a3412;
      line-height:1.8;
    ">
      <b>補款提醒：</b> 尚有補款金額
      <b>$${Number(order.second_payment_amount || money.secondPaymentAmount || 0)}</b><br>
      補款狀態：<b>${formatSecondPaymentStatus(order.second_payment_status)}</b>

${
  order.second_payment_status !== "paid" &&
  order.second_payment_status !== "submitted"
    ? renderSecondPaymentInfo(order, money)
    : ""
}

    ${
      order.second_payment_status === "paid"
        ? `
          <div style="
            margin-bottom:14px;
            background:#ecfdf5;
            border:1px solid #bbf7d0;
            border-radius:16px;
            padding:14px;
            color:#166534;
            line-height:1.8;
          ">
            <b>補款完成</b><br>
            我們已確認收到你的補款，謝謝你。
          </div>
        `
        : order.second_payment_status === "submitted"
        ? `
          <div style="
            margin-bottom:14px;
            background:#eff6ff;
            border:1px solid #bfdbfe;
            border-radius:16px;
            padding:14px;
            color:#1d4ed8;
            line-height:1.8;
          ">
            <b>已送出補款資訊</b><br>
            目前正在等待我們確認入帳，請留意後續通知。
          </div>
        `
        : `
          <div style="
            margin-bottom:14px;
            background:#fff;
            border:1px solid #f3e5da;
            border-radius:18px;
            padding:16px;
          ">
            <div style="font-weight:800;color:#4f433c;margin-bottom:10px;">
              補款資料填寫
            </div>

            <div style="display:grid;gap:10px;">
              <input
                id="secondLast5-${order.id}"
                type="text"
                placeholder="請輸入實際付款帳號末五碼"
                style="width:100%;box-sizing:border-box;border:1px solid #f0d9c7;background:#fffaf6;border-radius:14px;padding:12px 14px;font-size:14px;"
              >

              <input
  id="secondTime-${order.id}"
  type="datetime-local"
  style="width:100%;box-sizing:border-box;border:1px solid #f0d9c7;background:#fffaf6;border-radius:14px;padding:12px 14px;font-size:14px;"
>

              <textarea
                id="secondNote-${order.id}"
                placeholder="備註（選填）"
                style="width:100%;box-sizing:border-box;border:1px solid #f0d9c7;background:#fffaf6;border-radius:14px;padding:12px 14px;font-size:14px;min-height:90px;"
              ></textarea>

            <button
  type="button"
  class="second-payment-btn"
  data-order-id="${escapeHtml(order.id)}"
  style="border:none;border-radius:999px;padding:12px 18px;background:linear-gradient(135deg,#ffb36b,#ff8b3d);color:#fff;font-size:14px;font-weight:800;cursor:pointer;"
>
  我已完成補款
</button>
            </div>
          </div>
        `
    }
  `
  : ""
}

        ${
          money.refundAmount > 0
          ? `
            <div style="
              margin-bottom:14px;
              background:#eff6ff;
              border:1px solid #bfdbfe;
              border-radius:16px;
              padding:14px;
              color:#1d4ed8;
              line-height:1.8;
            ">
              <b>退款提醒：</b> 應退款金額 <b>$${money.refundAmount}</b>
            </div>
          `
          : ""
        }

        <div style="
          background:#fff;
          border:1px solid #f3e5da;
          border-radius:18px;
          padding:16px;
        ">
          <div style="font-weight:800;color:#4f433c;margin-bottom:10px;">
            商品明細
          </div>

          ${
            items.length === 0
            ? `<div style="color:#8b776a;">尚無商品資料</div>`
            : items.map(item => {
                const isCancelled = item.status === "cancelled"
                return `
                  <div style="
                    padding:10px 0;
                    border-bottom:1px dashed #eee1d6;
                    opacity:${isCancelled ? 0.55 : 1};
                    text-decoration:${isCancelled ? "line-through" : "none"};
                  ">
                    <div style="font-weight:700;color:#4f433c;">
                      ${escapeHtml(item.product_name || "-")}
                    </div>

                    <div style="margin-top:4px;font-size:14px;color:#7a6558;line-height:1.7;">
                      規格：${escapeHtml(item.variant_name || "-")}<br>
                      數量：${item.quantity || 1}<br>
                      單價：$${item.price || 0}<br>
                      狀態：${formatItemStatus(item.status)}
                    </div>
                  </div>
                `
              }).join("")
              
              
          }
        </div>

        <div style="margin-top:14px;font-size:14px;color:#7a6558;line-height:1.8;">
          運送方式：${escapeHtml(order.shipping_method || "-")}<br>
          ${
            order.shipping_method === "交貨便"
            ? `門市：${escapeHtml(order.store_name || "-")} / 店號：${escapeHtml(order.store_code || "-")}`
            : ""
          }
        </div>
          </div>
    `
  }).join("")

  // 複製補款金額

queryResult.querySelectorAll(".copy-second-amount-btn").forEach(btn=>{

  btn.addEventListener("click", async ()=>{

    try{

      await navigator.clipboard.writeText(btn.dataset.amount)

      alert("補款金額已複製")

    }catch(error){

      console.error("複製補款金額失敗：", error)

      alert("複製失敗，請手動輸入補款金額")

    }

  })

})

// ========================================
// 複製銀行代碼及銀行帳號
// ========================================

queryResult.querySelectorAll(
  ".copy-second-payment-value"
).forEach(btn=>{

  btn.addEventListener("click", async ()=>{

    try{

      await navigator.clipboard.writeText(
        btn.dataset.value
      )

      alert(`${btn.dataset.label}已複製`)

    }catch(error){

      console.error("複製付款資訊失敗", error)

      alert("複製失敗，請手動複製")

    }

  })

})


// ========================================
// 切換至 Email + 電話查詢
// ========================================

queryResult.querySelectorAll(
  ".verify-payment-details-btn"
).forEach(btn=>{

  btn.addEventListener("click", ()=>{

    queryOrderNumber.value = ""

    renderEmpty(
      "請驗證訂單資訊",
      "請輸入下單時的 Email 與電話，重新查詢補款資訊。"
    )

    queryEmail.scrollIntoView({
      behavior: "smooth",
      block: "center"
    })

    queryEmail.focus({
      preventScroll: true
    })

  })

})

  queryResult.querySelectorAll(".second-payment-btn").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      submitSecondPayment(btn.dataset.orderId || "")
    })
  })
}

function renderEmpty(title, text){
  queryResult.innerHTML = `
    <div class="result-empty">
      <div class="result-icon">📦</div>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(text)}</p>
    </div>
  `
}

function renderError(text){
  queryResult.innerHTML = `
    <div class="result-empty">
      <div class="result-icon">⚠️</div>
      <h3>發生錯誤</h3>
      <p>${escapeHtml(text)}</p>
    </div>
  `
}

function normalizePhone(str){
  return String(str || "").replace(/\D/g, "")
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
    firstCharge,
    totalAmount,
    finalFullAmount,
    secondPaymentAmount,
    refundAmount
  }
}

function calcOrderStatus(items){
  const active = items.filter(i => i.status !== "cancelled")

  if(active.length === 0){
    return { text: "已取消", color: "#9ca3af" }
  }

  const total = active.length
  const ordered = active.filter(i => i.status === "ordered").length
  const arrived = active.filter(i => i.status === "arrived").length
  const shipped = active.filter(i => i.status === "shipped").length

  if(shipped === total){
    return { text: "已完成寄送", color: "#22c55e" }
  }

  if(shipped > 0){
    return { text: "部分出貨", color: "#f59e0b" }
  }

  if(arrived === total){
    return { text: "已回台，等待出貨", color: "#3b82f6" }
  }

  if(arrived > 0){
    return { text: "等待商品回台", color: "#6366f1" }
  }

  if(ordered === total){
    return { text: "已下單（等待回台）", color: "#0ea5e9" }
  }

  if(ordered > 0){
    return { text: "部分已購買", color: "#06b6d4" }
  }

  return { text: "新訂單（未處理）", color: "#ef4444" }
}

function formatItemStatus(status){
  return {
    pending: "未處理",
    ordered: "已購買",
    arrived: "已回台",
    shipped: "已出貨",
    cancelled: "已取消"
  }[status] || "未處理"
}

function formatAdminStatus(status){
  return {
    checking: "付款狀態：等待對帳",
    paid: "付款狀態：對帳完成",
    hold: "付款狀態：暫停處理"
  }[status] || "付款狀態：未設定"
}

function formatDateTime(dateStr){
  if(!dateStr) return "-"
  return new Date(dateStr).toLocaleString("zh-TW")
}

function maskPhone(phone){
  const digits = normalizePhone(phone)
  if(digits.length < 4) return phone
  return digits.slice(0, 4) + "****" + digits.slice(-2)
}

function maskEmail(email){
  const str = String(email || "")
  if(!str.includes("@")) return str

  const [name, domain] = str.split("@")
  if(name.length <= 2){
    return `${name[0] || ""}***@${domain}`
  }

  return `${name.slice(0, 2)}***@${domain}`
}

function escapeHtml(str){
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

// ========================================
// 顯示補款方式及付款資訊
// ========================================

function renderSecondPaymentInfo(order, money){

  const method = order.second_payment_method

  const details = order.second_payment_details

  const amount = Number(
    order.second_payment_amount ||
    money.secondPaymentAmount ||
    0
  )

  let paymentHtml = ""


  // ======================================
  // 綠界金流
  // ======================================

  if(method === "ecpay" && details){

    let paymentUrl = ""

    try{

      const url = new URL(
        details.info || SECOND_PAYMENT_URL
      )

      if(
        url.protocol === "https:" &&
        ["p.ecpay.com.tw", "ecpay.com.tw"].includes(
          url.hostname
        )
      ){

        paymentUrl = url.href

      }

    }catch(error){

      console.error("付款連結格式錯誤", error)

    }

    paymentHtml = paymentUrl
      ? `

        <div style="font-size:14px;margin-bottom:8px;">
          金流服務：綠界科技 ECPay
        </div>

        <div style="font-size:13px;line-height:1.8;">
          請依照本筆訂單的補款金額完成付款。
        </div>

        ${renderCopyPaymentAmount(amount)}

        <a
          href="${escapeHtml(paymentUrl)}"
          target="_blank"
          rel="noopener noreferrer"
          style="
            display:block;
            margin-top:10px;
            padding:12px 16px;
            border-radius:10px;
            background:#48745d;
            color:#fff;
            text-align:center;
            text-decoration:none;
            font-size:15px;
            font-weight:700;
          "
        >
          前往綠界付款 →
        </a>

      `
      : `<div>付款連結異常，請聯繫官方客服。</div>`

  }


  // ======================================
  // 銀行轉帳
  // ======================================

  else if(method === "bank"){

    if(!details){

      paymentHtml = renderPaymentVerifyHint()

    }else{

      const bankCode = String(
        details.bank_code || ""
      )

      const bankAccount = String(
        details.bank_account || ""
      )

      if(
        !/^\d{3}$/.test(bankCode) ||
        !/^\d+$/.test(bankAccount)
      ){

        paymentHtml = `
          銀行轉帳資訊尚未設定完成，
          請聯繫官方客服。
        `

      }else{

        paymentHtml = `

          <div style="font-size:14px;font-weight:700;margin-bottom:10px;">
            銀行轉帳
          </div>

          ${renderPaymentCopyField(
            "銀行代碼",
            bankCode
          )}

          ${renderPaymentCopyField(
            "銀行帳號",
            bankAccount
          )}

          ${renderCopyPaymentAmount(amount)}

        `

      }

    }

  }


  // ======================================
  // 自訂補款方式
  // ======================================

  else if(method === "custom"){

    if(!details){

      paymentHtml = renderPaymentVerifyHint()

    }else{

      paymentHtml = `

        <div style="font-size:14px;font-weight:700;margin-bottom:8px;">
          指定補款方式
        </div>

        <div style="
          white-space:pre-wrap;
          overflow-wrap:anywhere;
          background:#fff;
          border:1px solid #f0d9c7;
          border-radius:10px;
          padding:12px;
          font-size:14px;
        ">${escapeHtml(
          details.info || "請聯繫官方客服確認付款方式。"
        )}</div>

        ${renderCopyPaymentAmount(amount)}

      `

    }

  }


  // ======================================
  // 未取得付款設定
  // ======================================

  else{

    paymentHtml = `
      補款資訊暫時無法取得，請聯繫官方客服。
    `

  }


  // ======================================
  // 共用補款資訊外框
  // ======================================

  return `

    <div style="
      margin-top:10px;
      background:linear-gradient(180deg,#fffaf5 0%,#fff 100%);
      border:1px solid #f7c9a8;
      border-radius:14px;
      padding:14px 16px;
      color:#7c2d12;
    ">

      <div style="
        font-size:15px;
        font-weight:800;
        color:#9a3412;
        margin-bottom:8px;
      ">
        補款資訊
      </div>

      ${paymentHtml}

      <div style="
        margin-top:12px;
        font-size:12px;
        line-height:1.8;
        color:#9a6b50;
      ">
        付款完成後請保留交易紀錄。<br>
        如需其他付款方式，請私訊官方客服。
      </div>

    </div>

  `

}


// ========================================
// 銀行代碼及銀行帳號顯示格
// ========================================

function renderPaymentCopyField(label, value){

  return `

    <div style="
      padding:12px;
      margin-bottom:8px;
      background:#fff;
      border:1px solid #f0d9c7;
      border-radius:12px;
    ">

      <div style="
        font-size:12px;
        color:#9a6b50;
        margin-bottom:4px;
      ">
        ${escapeHtml(label)}
      </div>

      <div style="
        display:flex;
        justify-content:space-between;
        align-items:center;
        flex-wrap:wrap;
        gap:8px;
      ">

        <div style="
          font-size:17px;
          font-weight:800;
          color:#4f433c;
          overflow-wrap:anywhere;
          min-width:0;
        ">
          ${escapeHtml(value)}
        </div>

        <button
          type="button"
          class="copy-second-payment-value"
          data-value="${escapeHtml(value)}"
          data-label="${escapeHtml(label)}"
          style="
            border:1px solid #e7d5c5;
            background:#fff8f2;
            color:#795d45;
            border-radius:8px;
            padding:6px 10px;
            font-size:12px;
            cursor:pointer;
          "
        >
          複製
        </button>

      </div>

    </div>

  `

}


// ========================================
// 共用複製補款金額按鈕
// ========================================

function renderCopyPaymentAmount(amount){

  return `

    <button
      type="button"
      class="copy-second-amount-btn"
      data-amount="${amount}"
      style="
        display:block;
        width:100%;
        margin-top:12px;
        padding:10px;
        border:1px solid #e7d5c5;
        border-radius:10px;
        background:#fff;
        color:#795d45;
        font-weight:700;
        cursor:pointer;
      "
    >
      複製補款金額
    </button>

  `

}


// ========================================
// 補款資訊查詢驗證提醒
// ========================================

function renderPaymentVerifyHint(){

  return `

    <div style="
      font-size:14px;
      line-height:1.8;
      margin-bottom:10px;
    ">
      🔒 為保障付款資訊安全，
      請使用下單時的 Email 與電話查詢補款資訊。
    </div>

    <button
      type="button"
      class="verify-payment-details-btn"
      style="
        display:block;
        width:100%;
        border:none;
        border-radius:10px;
        padding:12px;
        font-weight:700;
        background:#48745d;
        color:white;
        cursor:pointer;
      "
    >
      使用 Email ＋ 電話查詢
    </button>

  `

}

function formatSecondPaymentStatus(status){
  return {
    unpaid: "尚未補款",
    submitted: "已送出，等待確認",
    paid: "補款完成"
  }[status] || "尚未補款"
}
// ========================================
// 補款身分驗證視窗
// ========================================

const verifyModal =
  document.getElementById("paymentVerifyModal")

const verifyForm =
  document.getElementById("paymentVerifyForm")

const verifyEmail =
  document.getElementById("paymentVerifyEmail")

const verifyPhone =
  document.getElementById("paymentVerifyPhone")

const verifyError =
  document.getElementById("paymentVerifyError")

const verifySubmit =
  document.getElementById("paymentVerifySubmit")

const verifyCancel =
  document.getElementById("paymentVerifyCancel")

const verifyClose =
  document.getElementById("paymentVerifyClose")


let pendingPayment = null
let paymentSubmitting = false


// ========================================
// 顯示驗證錯誤
// ========================================

function showVerifyError(message){

  verifyError.textContent = message
  verifyError.hidden = !message

}


// ========================================
// 開啟驗證視窗
// ========================================

function openPaymentVerify(payment){

  pendingPayment = payment

  verifyForm.reset()

  showVerifyError("")

  verifyModal.showModal()

  verifyEmail.focus()

}


// ========================================
// 關閉驗證視窗
// ========================================

function closePaymentVerify(){

  if(paymentSubmitting) return

  verifyModal.close()

}


verifyCancel.addEventListener(
  "click",
  closePaymentVerify
)

verifyClose.addEventListener(
  "click",
  closePaymentVerify
)


// 防止送出過程按 ESC 關閉

verifyModal.addEventListener("cancel", (event)=>{

  if(paymentSubmitting){

    event.preventDefault()

  }

})


// 關閉後清除驗證資訊

verifyModal.addEventListener("close", ()=>{

  pendingPayment = null

  verifyForm.reset()

  showVerifyError("")

})


// ========================================
// 補款 RPC 共用送出功能
// ========================================

async function sendSecondPayment(
  payment,
  email,
  phone
){

  const { data, error } = await supabase.rpc(
    "submit_second_payment",
    {
      p_order_id: payment.orderId,

      p_order_number:
        payment.orderNumber || null,

      p_email: email || null,

      p_phone: phone || null,

      p_second_payment_last5:
        payment.last5,

      p_second_payment_time:
        payment.remitTime,

      p_second_payment_note:
        payment.note || null
    }
  )

  if(error){

    console.error(
      "submit second payment rpc error:",
      error
    )

    throw new Error(
      "補款資料送出失敗，請稍後再試"
    )

  }

  if(!data?.success){

    throw new Error(
      data?.message || "補款資料送出失敗"
    )

  }

  return data

}


// ========================================
// 彈窗確認並提交補款
// ========================================

verifyForm.addEventListener(
  "submit",
  async (event)=>{

    event.preventDefault()

    if(paymentSubmitting || !pendingPayment){

      return

    }

    const email =
      verifyEmail.value.trim().toLowerCase()

    const phone =
      normalizePhone(verifyPhone.value)

    if(!email || !phone){

      showVerifyError(
        "請輸入下單時的 Email 及電話"
      )

      return

    }

    showVerifyError("")

    paymentSubmitting = true

    verifySubmit.disabled = true
    verifyCancel.disabled = true
    verifyClose.disabled = true
    verifyEmail.disabled = true
    verifyPhone.disabled = true

    verifySubmit.textContent = "驗證及送出中..."

    let success = false

    try{

      await sendSecondPayment(
        pendingPayment,
        email,
        phone
      )

      success = true

    }catch(error){

      showVerifyError(
        error.message ||
        "補款資料送出失敗，請稍後再試"
      )

    }finally{

      paymentSubmitting = false

      verifySubmit.disabled = false
      verifyCancel.disabled = false
      verifyClose.disabled = false
      verifyEmail.disabled = false
      verifyPhone.disabled = false

      verifySubmit.textContent =
        "確認並提交補款"

    }

    if(success){

      verifyModal.close()

      alert(
        "已送出補款資訊，請等待對帳確認"
      )

      handleQuery()

    }

  }
)


// ========================================
// 客人點擊「我已完成補款」
// ========================================

window.submitSecondPayment =
async function(orderId){

  if(paymentSubmitting || verifyModal.open){

    return

  }

  const last5 =
    document.getElementById(
      `secondLast5-${orderId}`
    )?.value.trim() || ""

  const remitRaw =
    document.getElementById(
      `secondTime-${orderId}`
    )?.value || ""

  const remitTime =
    remitRaw ? remitRaw.replace("T", " ") : ""

  const note =
    document.getElementById(
      `secondNote-${orderId}`
    )?.value.trim() || ""


  // 先檢查補款資料

  if(!/^\d{5}$/.test(last5)){

    alert(
      "請輸入正確的五位數匯款帳號末五碼"
    )

    return

  }

  if(!remitTime){

    alert("請選擇補款日期時間")

    return

  }


  const orderNumber =
    queryOrderNumber.value.trim().toUpperCase()

  const email =
    queryEmail.value.trim().toLowerCase()

  const phone =
    normalizePhone(queryPhone.value)


  // 整理本次補款資料

  const payment = {

    orderId,
    orderNumber,
    last5,
    remitTime,
    note

  }


  // 訂單編號查詢：
  // 開啟身分驗證彈窗

  if(orderNumber || !email || !phone){

    openPaymentVerify(payment)

    return

  }


  // Email + 電話查詢：
  // 直接提交補款資料

  const btn = Array.from(
    queryResult.querySelectorAll(
      ".second-payment-btn"
    )
  ).find(
    el => el.dataset.orderId === orderId
  )


  paymentSubmitting = true

  if(btn){

    btn.disabled = true
    btn.textContent = "補款資料送出中..."

  }

  let success = false

  try{

    await sendSecondPayment(
      payment,
      email,
      phone
    )

    success = true

  }catch(error){

    alert(
      error.message ||
      "補款資料送出失敗，請稍後再試"
    )

  }finally{

    paymentSubmitting = false

    if(btn){

      btn.disabled = false
      btn.textContent = "我已完成補款"

    }

  }

  if(success){

    alert(
      "已送出補款資訊，請等待對帳確認"
    )

    handleQuery()

  }

}