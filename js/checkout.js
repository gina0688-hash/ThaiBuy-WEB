import { supabase } from "./supabase.js"
import {
  getCart,
  saveCart,
  validateCartItems
} from "./cart.js"
function escapeHtml(str){
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

let cart = getCart()
let isSubmitting = false
let eventProducts = []
let eventProductsLoaded = false

function getOriginalItemsTotal(){
  return cart.reduce((sum, item) => {
    return sum + Number(item.original_price || 0) * Number(item.quantity || 1)
  }, 0)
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

  // 模式1：最多只收一筆，上限100
  if(feeMode === "cap100"){
    return getC2CBaseFee(Math.min(total, 5000))
  }

  // 模式2：超過5000就分段累加
  let remaining = total
  let fee = 0

  while(remaining > 0){
    const chunk = Math.min(remaining, 5000)
    fee += getC2CBaseFee(chunk)
    remaining -= chunk
  }

  return fee
}

function getC2CFeeMode(){
  return document.querySelector('input[name="c2cFeeMode"]:checked')?.value || "split"
}

window.updateShippingNotice = function(){
  const shippingMethod = document.getElementById("shippingMethod")?.value
  const notice = document.getElementById("shippingNotice")

  if(!notice) return

if(shippingMethod === "交貨便"){
  const feeMode = getC2CFeeMode()
  const fee = calcC2CShippingFee(getOriginalItemsTotal(), feeMode)

    notice.innerHTML = `
  <b>📦 交貨便</b><br>
  • 有保險之配送項目，須先匯款運費，直接加總在訂單總金額上。<br>
  • 本筆訂單依商品原價計算之運費為：<b>TWD $${fee}</b><br>
  • 目前運費模式：<b>${feeMode === "cap100" ? "最高只收 100 元" : "超過 5000 元分段累加"}</b><br>
  • 選擇此方式者，須在下單時填寫完整運送資訊。
`
}else if(shippingMethod === "賣貨便"){

    const riskAgreed =
      document.getElementById("agreeShippingRisk")?.checked || false

    notice.innerHTML = `
      <b>📦 賣貨便</b><br>

      • 無商品全額保障之配送方式，
        <b>本次訂單總金額不先加運費</b>。<br>

      • 商品抵達超商後，若無二補，
        將支付最低商品價格 20 + 運費 38 元。<br>

      • 其中 20 元為包材費，因此不會進行後續退還，
        <b>請勿自行先扣除</b>。

      <div class="shipping-risk-box">

        <div class="shipping-risk-title">
          ⚠️ 包裹遺失風險
        </div>

        <p>
          若包裹於物流配送過程中遺失，
          <strong>
            已另外支付的商品款項無法獲得賣貨便平台理賠。
          </strong>
          若無法接受此風險，請選擇交貨便。
          下單前務必審慎選擇。
        </p>

        <label class="shipping-risk-agreement">

          <input
            type="checkbox"
            id="agreeShippingRisk"
            ${riskAgreed ? "checked" : ""}
          >

          <span>
            我已了解上述配送風險及理賠限制，
            並確認選擇賣貨便。
          </span>

        </label>

      </div>
    `
  }else{
    notice.innerHTML = ""
  }
}

window.toggleC2CFields = function(){
  const shippingMethod = document.getElementById("shippingMethod")?.value
  const block = document.getElementById("c2cFields")
const feeModeWrap = document.getElementById("c2cFeeModeWrap")

  if(!block) return

if(shippingMethod === "交貨便"){
  if(block) block.style.display = "block"
  if(feeModeWrap) feeModeWrap.style.display = "block"
}else{
  if(block) block.style.display = "none"
  if(feeModeWrap) feeModeWrap.style.display = "none"

  const receiverName = document.getElementById("receiverName")
  const receiverPhone = document.getElementById("receiverPhone")
  const storeName = document.getElementById("storeName")
  const storeCode = document.getElementById("storeCode")

  if(receiverName) receiverName.value = ""
  if(receiverPhone) receiverPhone.value = ""
  if(storeName) storeName.value = ""
  if(storeCode) storeCode.value = ""

  const defaultMode = document.querySelector('input[name="c2cFeeMode"][value="split"]')
  if(defaultMode) defaultMode.checked = true
}
}

// ========================================
// 結帳商品驗證
// ========================================

async function validateCartWithLatestData(){

  return await validateCartItems(cart)

}


// ========================================
// 顯示商品無法結帳的原因
// ========================================

function showCartValidation(validation){

  const notice = document.getElementById(
    "cartValidationNotice"
  )

  const message = document.getElementById(
    "cartValidationMessage"
  )

  if(!notice || !message) return


  if(validation.ok){

    notice.style.display = "none"

    message.textContent = ""

    return

  }


  notice.style.display = "block"


  if(validation.error){

    message.textContent = validation.error

    return

  }


  const details = (validation.issues || [])
    .map(({ item, reason }) =>

      `${item.product_name} / ${item.variant}\n${reason}`

    )
    .join("\n\n")


  message.textContent =
    "⚠️ 以下商品目前無法結帳：\n\n" +
    details +
    "\n\n請返回購物車調整商品後再下單。"

}


// ======================================
// 活動登記：讀取購物車內的活動商品
// ======================================

async function loadEventProducts(){

  eventProductsLoaded = false

  const section = document.getElementById(
    "eventRegistrationSection"
  )

  const productIds = [...new Set(
    cart.map(i => i.product_id).filter(Boolean)
  )]

  if(productIds.length === 0){
    eventProducts = []
    eventProductsLoaded = true
    renderEventRegistration()
    return
  }

  const { data, error } = await supabase
    .from("products")
    .select("id, name, event_registration_enabled")
    .in("id", productIds)

  if(error){
    console.error("活動商品讀取失敗:", error)

    if(section){
      section.style.display = "block"
      document.getElementById(
        "eventRegistrationList"
      ).textContent = "活動資料載入失敗，請重新整理頁面。"
    }

    return
  }

  eventProducts = (data || []).filter(
    p => p.event_registration_enabled === true
  )

  eventProductsLoaded = true

  renderEventRegistration()
}

// ======================================
// 活動登記：顯示填寫區塊
// ======================================

function renderEventRegistration(){

  const section = document.getElementById(
    "eventRegistrationSection"
  )

  const list = document.getElementById(
    "eventRegistrationList"
  )

  if(!section || !list) return

  if(eventProducts.length === 0){
    section.style.display = "none"
    list.innerHTML = ""
    return
  }

  section.style.display = "block"

  list.innerHTML = eventProducts.map(p => `
    <div style="
      margin-top:12px;
      padding:14px;
      border:1px solid #f5c6d8;
      border-radius:10px;
      background:#fff4f8;
    ">

      <div style="
        font-weight:bold;
        color:#be185d;
        margin-bottom:10px;
      ">
        🎫 ${escapeHtml(p.name)}
      </div>

      <label style="
        display:flex;
        align-items:center;
        gap:8px;
        cursor:pointer;
      ">
        <input
          type="checkbox"
          id="eventJoin-${p.id}"
          onchange="toggleEventFields('${p.id}')"
          style="width:auto;"
        >
        <span>我要參加活動登記</span>
      </label>

      <div
        id="eventFields-${p.id}"
        style="display:none;margin-top:14px;"
      >

        <div class="form-grid two-col">

          <div class="field full">
            <label>護照英文姓名（必填）</label>
            <input
              id="passportName-${p.id}"
              placeholder="請依護照英文姓名填寫"
              autocomplete="off"
              maxlength="150"
            >
          </div>

          <div class="field full">
            <label>護照號碼（必填）</label>
            <input
              id="passportNumber-${p.id}"
              placeholder="請填寫護照號碼"
              autocomplete="off"
              maxlength="30"
            >
          </div>

        </div>

        <small style="
          display:block;
          color:#9d174d;
          margin-top:8px;
          line-height:1.7;
        ">
          勾選參加活動即表示同意提供上述資料，
          供 ThaiBuy 及活動主辦單位辦理本次活動登記使用。
          請務必確認資料正確。
        </small>

      </div>
    </div>
  `).join("")
}

// ======================================
// 活動登記：展開或隱藏護照欄位
// ======================================

window.toggleEventFields = function(productId){

  const checked = document.getElementById(
    `eventJoin-${productId}`
  )?.checked

  const fields = document.getElementById(
    `eventFields-${productId}`
  )

  const passportName = document.getElementById(
    `passportName-${productId}`
  )

  const passportNumber = document.getElementById(
    `passportNumber-${productId}`
  )

  if(!fields) return

  fields.style.display = checked ? "block" : "none"

  if(!checked){
    if(passportName) passportName.value = ""
    if(passportNumber) passportNumber.value = ""
  }
}

function render(){
  const summary = document.getElementById("orderSummary")
  summary.innerHTML = ""

  const hasLimitedDeposit = cart.some(item =>
    item.preorder_type === "limited" && item.deposit_required
  )

 const limitedDepositItem = cart.find(item =>
  item.preorder_type === "limited" && item.deposit_required
)

const orderDepositAmount = hasLimitedDeposit
  ? Number(limitedDepositItem?.deposit_amount ?? 0)
  : 0

  const shippingMethod = document.getElementById("shippingMethod")?.value || ""
  const originalItemsTotal = getOriginalItemsTotal()

  let productChargeTotal = 0

  cart.forEach(item => {
    const safeProductName = escapeHtml(item.product_name || item.name)
const safeVariant = escapeHtml(item.variant)
const safePreorderLabel = item.preorder_type === "limited" ? "限量預購" : "一般預購"
    if(!hasLimitedDeposit){
      productChargeTotal += Number(item.checkout_price || 0) * Number(item.quantity || 1)
    }

    summary.innerHTML += `
  <div style="margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid #eee;">
    <div><b>${safeProductName}</b></div>
    <div>${safeVariant}</div>
    <div style="font-size:13px;color:#666;">
      ${safePreorderLabel}
    </div>
    <div>商品原價：TWD $${Number(item.original_price || 0)}</div>
    <div>x ${Number(item.quantity || 1)}</div>
    ${
      hasLimitedDeposit
        ? `
          <div>商品原價小計：TWD $${Number(item.original_price || 0) * Number(item.quantity || 1)}</div>
        `
        : `
          <div>本次收款：TWD $${Number(item.checkout_price || 0)}</div>
          <div><b>小計：TWD $${Number(item.checkout_price || 0) * Number(item.quantity || 1)}</b></div>
        `
    }
  </div>
`
  })

  if(hasLimitedDeposit){
    productChargeTotal = orderDepositAmount
  }

  const c2cFeeMode = getC2CFeeMode()

const shippingFee = shippingMethod === "交貨便"
  ? calcC2CShippingFee(originalItemsTotal, c2cFeeMode)
  : 0

  const orderTotal = originalItemsTotal + shippingFee
  const finalTotal = hasLimitedDeposit
    ? productChargeTotal
    : productChargeTotal + shippingFee

  document.getElementById("total").innerHTML = hasLimitedDeposit
    ? `
      <div>商品金額：TWD $${originalItemsTotal}</div>
      <div>運費：TWD $${shippingFee}</div>
      <div>總金額：TWD $${orderTotal}</div>
      <div>訂金金額：TWD $${productChargeTotal}</div>
      <div style="font-size:28px;font-weight:bold;margin-top:8px;">
        此次收款：TWD $${finalTotal}
      </div>
    `
    : `
      <div>商品金額：TWD $${originalItemsTotal}</div>
      <div>運費：TWD $${shippingFee}</div>
      <div>總金額：TWD $${orderTotal}</div>
      <div style="font-size:28px;font-weight:bold;margin-top:8px;">
        此次收款：TWD $${finalTotal}
      </div>
    `

  window.updateShippingNotice()
  window.toggleC2CFields()

  const notice = document.getElementById("checkoutNotice")
  if(notice){
    notice.innerHTML = hasLimitedDeposit
      ? `
        <b>下單前請確認：</b><br>
        1. 此訂單包含限量預購商品。<br>
        2. 本次結帳金額為訂金，非商品全額。<br>
        3. 商品原價已列於上方供確認，但本次整筆訂單僅先收取訂金 TWD $${orderDepositAmount}。<br>
        4. 後續將依實際購得結果通知補款或退款。<br>
        5. 送出訂單即表示你已理解上述付款規則。
      `
      : ""
  }
}
// ======================================
// 活動登記：收集及驗證資料
// ======================================

function collectEventRegistrations(){

  if(!eventProductsLoaded){
    alert("活動資料尚未載入完成，請重新整理或稍後再試")
    return null
  }

  const registrations = []

  for(const p of eventProducts){

    const checked = document.getElementById(
      `eventJoin-${p.id}`
    )?.checked

    if(!checked) continue

    const passportName = document.getElementById(
      `passportName-${p.id}`
    )?.value.trim() || ""

    const passportNumber = document.getElementById(
      `passportNumber-${p.id}`
    )?.value.trim() || ""

    if(!passportName){
      alert(`請填寫「${p.name}」的護照英文姓名`)
      return null
    }

    if(!passportNumber){
      alert(`請填寫「${p.name}」的護照號碼`)
      return null
    }

    registrations.push({
      product_id: p.id,
      passport_name: passportName.toUpperCase(),
      passport_number: passportNumber.toUpperCase()
    })
  }

  return registrations
}


window.submitOrder = async function(){
  if(isSubmitting){
    return
  }

  const submitBtn = document.getElementById("submitOrderBtn")
  isSubmitting = true

  if(submitBtn){
    submitBtn.disabled = true
    submitBtn.textContent = "送出中..."
  }

  try{
    const name = document.getElementById("name").value.trim()
  const phone = document.getElementById("phone").value.trim()
  const communityName = document.getElementById("communityName").value.trim()
  const email = document.getElementById("email").value.trim()
  const bankLast5 = document.getElementById("bankLast5").value.trim()
  const expectedRemitTime = document.getElementById("expectedRemitTime").value.trim()
  const contactMethod = document.getElementById("contactMethod").value
  const contactAccount = document.getElementById("contactAccount").value.trim()
  const shippingMethod = document.getElementById("shippingMethod").value
  const receiverName = document.getElementById("receiverName")?.value.trim() || ""
  const receiverPhone = document.getElementById("receiverPhone")?.value.trim() || ""
  const storeName = document.getElementById("storeName")?.value.trim() || ""
  const storeCode = document.getElementById("storeCode")?.value.trim() || ""
  const agreeNotice = document.getElementById("agreeNotice")?.checked

  if(!name){
    alert("請填本名")
    return
  }

  if(!phone){
    alert("請填電話")
    return
  }

  if(!email){
    alert("請填Email")
    return
  }

  if(!bankLast5){
    alert("請填匯款帳號末五碼")
    return
  }

  if(!expectedRemitTime){
    alert("請填預計匯款時間")
    return
  }

  if(!contactMethod){
    alert("請選擇聯繫方式")
    return
  }

  if(!contactAccount){
    alert("請填聯繫帳號")
    return
  }

if(!shippingMethod){
  alert("請選擇運送方式")
  return
}

// 賣貨便配送風險確認
if(shippingMethod === "賣貨便"){

  const riskCheckbox =
    document.getElementById("agreeShippingRisk")

  if(!riskCheckbox?.checked){

    alert(
      "請先閱讀並勾選賣貨便配送風險確認，" +
      "若無法接受此風險，請改選交貨便。"
    )

    riskCheckbox?.scrollIntoView({
      behavior: "smooth",
      block: "center"
    })

    riskCheckbox?.focus({
      preventScroll: true
    })

    return

  }

}

if(!agreeNotice){
  alert("請先勾選同意 ThaiBuy 代購下單規則")
  return
}

  if(shippingMethod === "交貨便"){
    if(!receiverName){
      alert("請填寫交貨便收件本名")
      return
    }
    if(!receiverPhone){
      alert("請填寫交貨便收件電話")
      return
    }
    if(!storeName){
      alert("請填寫7-11門市")
      return
    }
    if(!storeCode){
      alert("請填寫7-11店號")
      return
    }
  }

  if(cart.length === 0){
    alert("購物車是空的")
    return
  }

const eventRegistrations = collectEventRegistrations()

if(eventRegistrations === null){
  return
}

  const hasLimitedDeposit = cart.some(i =>
    i.preorder_type === "limited" && i.deposit_required
  )

 const limitedDepositItem = cart.find(i =>
  i.preorder_type === "limited" && i.deposit_required
)

const productChargeTotal = hasLimitedDeposit
  ? Number(limitedDepositItem?.deposit_amount ?? 0)
  : cart.reduce((sum, i) =>
      sum + Number(i.checkout_price || 0) * Number(i.quantity || 1), 0)

  const originalItemsTotal = cart.reduce((sum, i) => {
    return sum + Number(i.original_price || 0) * Number(i.quantity || 1)
  }, 0)

 const c2cFeeMode = getC2CFeeMode()

const shippingFee = shippingMethod === "交貨便"
  ? calcC2CShippingFee(originalItemsTotal, c2cFeeMode)
  : 0

  const total = hasLimitedDeposit
    ? productChargeTotal
    : productChargeTotal + shippingFee

const rpcItems = cart.map(i => ({
  product_id: i.product_id ? String(i.product_id) : null,
  variant_id: i.variant_id ? String(i.variant_id) : null,
  product_name: String(i.product_name || i.name || ""),
  variant_name: String(i.variant || ""),
  price: Number(i.original_price || 0),
  quantity: Number(i.quantity || 1)
}))

// ========================================
// 確認購物車沒有在其他分頁被修改
// ========================================

if(
  JSON.stringify(getCart()) !==
  JSON.stringify(cart)
){

  showCartValidation({
    ok: false,
    issues: [],
    error: "購物車內容已變更，請重新整理結帳頁。"
  })

  alert(
    "購物車內容已變更，請重新整理結帳頁。"
  )

  return

}


// ========================================
// 送出訂單前再次確認商品狀態
// ========================================

const validation =
  await validateCartWithLatestData()

showCartValidation(validation)

if(!validation.ok){

  alert(
    validation.error ||
    "部分商品目前無法購買，請查看訂單摘要中的提示。"
  )

  document.getElementById(
    "cartValidationNotice"
  )?.scrollIntoView({

    behavior: "smooth",
    block: "center"

  })

  return

}


// 避免非同步驗證期間購物車又被變更

if(
  JSON.stringify(getCart()) !==
  JSON.stringify(cart)
){

  showCartValidation({
    ok: false,
    issues: [],
    error: "購物車內容已變更，請重新整理結帳頁。"
  })

  alert("購物車內容已變更，請重新整理結帳頁。")

  return

}

 const { data, error } = await supabase.rpc("create_order_with_event_registration", {
  p_customer_name: name,
  p_phone: phone,
  p_community_name: communityName || null,
  p_email: email,
  p_bank_last5: bankLast5,
  p_expected_remit_time: expectedRemitTime,
  p_contact_method: contactMethod,
  p_contact_account: contactAccount,
  p_total_amount: total,
  p_need_second_payment: hasLimitedDeposit,
  p_is_deposit_order: hasLimitedDeposit,
  p_second_payment_status: hasLimitedDeposit ? "unpaid" : null,
  p_shipping_method: shippingMethod,
  p_shipping_fee_mode: shippingMethod === "交貨便" ? c2cFeeMode : null,
  p_receiver_name: shippingMethod === "交貨便" ? receiverName : null,
  p_receiver_phone: shippingMethod === "交貨便" ? receiverPhone : null,
p_store_name: shippingMethod === "交貨便" ? storeName : null,
p_store_code: shippingMethod === "交貨便" ? storeCode : null,
p_items: rpcItems,
p_event_registrations: eventRegistrations
})

  if(error){
    console.error("create_order_with_event_registration error:", error)
    alert(`訂單建立失敗：${error.message || "未知錯誤"}`)
    return
  }

  if(!data?.success){
    alert(`訂單建立失敗：${data?.message || "未知錯誤"}`)
    return
  }
const orderNumber = data.order_number || data.order_id
const notifyToken = data.email_notify_token

try{
  const emailRes = await fetch('/api/send-order-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      orderNumber,
      notifyToken
    })
  })

  const emailJson = await emailRes.json()
  console.log("send-order-email result:", emailJson)
}catch(err){
  console.error("send-order-email error:", err)
}

saveCart([])
window.location.href = `./order-success.html?orderNumber=${encodeURIComponent(orderNumber)}&amount=${encodeURIComponent(total)}`
  }finally{
    isSubmitting = false

    if(submitBtn){
      submitBtn.disabled = false
      submitBtn.textContent = "送出訂單"
    }
  }
}

window.refreshCheckout = function(){
  render()
}

render()
loadEventProducts()


// ========================================
// 進入結帳頁時先確認商品狀態
// ========================================

async function initCheckoutValidation(){

  const validation =
    await validateCartWithLatestData()

  if(!isSubmitting){

    showCartValidation(validation)

  }

}

initCheckoutValidation()