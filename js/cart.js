import { supabase } from "./supabase.js"

function escapeHtml(str = ""){
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;")
}

// ⭐ 取得購物車
export function getCart(){
  const cart = JSON.parse(localStorage.getItem("cart") || "[]")

  return cart.map(item => ({
    ...item,
    product_name: item.product_name || item.name || "",
    variant_id: item.variant_id || null,
    original_price: Number(item.original_price ?? item.price ?? 0),
    checkout_price: Number(item.checkout_price ?? item.price ?? 0),
    preorder_type: item.preorder_type || "normal",
    deposit_required: item.deposit_required ?? false,
    deposit_amount: Number(item.deposit_amount ?? 0),
    quantity: Number(item.quantity || 1)
  }))
}

// ⭐ 存購物車
export function saveCart(cart){
  localStorage.setItem("cart", JSON.stringify(cart))
}

// ⭐ 加入購物車
export async function addToCart(itemData){

  let cart = getCart()

  const cartType = cart.length ? cart[0].preorder_type : null
  const newType = itemData.preorder_type

  if(cartType && cartType !== newType){
    alert("限量預購商品不可與一般預購商品一起結帳，請分開下單")
    return false
  }

 const existing = cart.find(i =>
  i.variant_id === itemData.variant_id &&
  i.preorder_type === itemData.preorder_type
)

  if(existing){
    existing.quantity += 1
  }else{
cart.push({
  product_id: itemData.product_id,
  shop_id: itemData.shop_id || null,
  product_name: itemData.product_name,
      variant_id: itemData.variant_id,
      name: `${itemData.product_name} / ${itemData.variant}`,
      variant: itemData.variant,
      original_price: Number(itemData.original_price || 0),
      checkout_price: Number(itemData.checkout_price || 0),
      preorder_type: itemData.preorder_type || "normal",
      deposit_required: !!itemData.deposit_required,
      deposit_amount: Number(itemData.deposit_amount || 0),
      quantity: 1
    })
  }

   saveCart(cart)
  await renderCart()
  return true
}

// ========================================
// 讀取購物車商品最新資料
// ========================================

async function readCartAvailability(cart){

  const variantMap = new Map()
  const shopMap = new Map()

  const variantIds = [...new Set(
    cart.map(item => item.variant_id)
      .filter(Boolean)
  )]

  if(!variantIds.length){

    return { variantMap, shopMap }

  }

  const { data, error } = await supabase
    .from("product_variants")
    .select(`
      id,
      product_id,
      price,
      stock,
      is_active,
      source_status,
      products (
        id,
        is_active,
        shop_id,
        source_status,
        preorder_deadline,
        preorder_type,
        deposit_required,
        deposit_amount
      )
    `)
    .in("id", variantIds)

  if(error) throw error


  // 整理商品及規格資料

  for(const row of data || []){

    const product = Array.isArray(row.products)
      ? row.products[0]
      : row.products

    variantMap.set(row.id, {
      ...row,
      product
    })

  }


  // 取得購物車商品所屬商城

  const shopIds = [...new Set(

    [...variantMap.values()]
      .map(row => row.product?.shop_id)
      .filter(Boolean)

  )]


  if(shopIds.length){

    const { data: shops, error: shopError } =
      await supabase
        .from("shops")
        .select("id, is_active")
        .in("id", shopIds)

    if(shopError) throw shopError

    for(const shop of shops || []){

      shopMap.set(shop.id, shop)

    }

  }

  return { variantMap, shopMap }

}


// ========================================
// 判斷商品無法購買的原因
// ========================================

function getCartItemIssue(item, latest, shopMap){

  if(!latest){

    return "此商品或規格已不存在"

  }

  const product = latest.product

  if(!product || product.is_active !== true){

    return "商品已下架"

  }

  if(
    String(latest.product_id) !==
    String(item.product_id)
  ){

    return "商品規格資料已變更"

  }

  if(latest.is_active !== true){

    return "此規格已停止販售"

  }


  // ======================================
  // 官方商城專屬限制
  // ======================================

  if(item.shop_id && item.shop_id !== product.shop_id){

    return "商品所屬商城已變更，請重新加入購物車"

  }

  if(product.shop_id){

    const shop = shopMap.get(product.shop_id)

    if(!shop || shop.is_active !== true){

      return "此商城尚未開放或暫停服務"

    }

    if(product.source_status === "sold_out"){

      return "官方商品已售完"

    }

    if(latest.source_status === "sold_out"){

      return "官方此規格已售完"

    }

    if(
      !["in_stock", "preorder"]
        .includes(product.source_status) ||

      !["in_stock", "preorder"]
        .includes(latest.source_status)
    ){

      return "官方貨態確認中，暫停接單"

    }


    // 結單時間

    if(product.preorder_deadline){

      const deadline = new Date(
        product.preorder_deadline
      ).getTime()

      if(!Number.isFinite(deadline)){

        return "結單時間確認中"

      }

      if(deadline <= Date.now()){

        return "此商品已超過代購結單時間"

      }

    }else if(product.source_status === "preorder"){

      return "結單時間確認中"

    }

    if(
      latest.price == null ||
      !Number.isFinite(Number(latest.price)) ||
      Number(latest.price) <= 0
    ){

      return "商品價格確認中"

    }

  }


  // ======================================
  // 共用庫存及價格檢查
  // ======================================

  const stock = Number(latest.stock || 0)
  const quantity = Number(item.quantity)

  if(
    !Number.isSafeInteger(quantity) ||
    quantity <= 0
  ){

    return "商品數量不正確"

  }

  if(stock <= 0){

    return "商品目前無法接單"

  }

  if(quantity > stock){

    return product.shop_id
      ? "可接單數量不足，請減少購買數量"
      : "商品庫存不足"

  }

  if(
    Number(item.original_price) !==
    Number(latest.price)
  ){

    return "商品價格已更新，請移除後重新加入"

  }

  if(
    product.shop_id &&
    Number(item.checkout_price) !== Number(latest.price)
  ){

    return "結帳價格已更新，請重新加入購物車"

  }

  if(item.preorder_type !== product.preorder_type){

    return "預購類型已變更，請重新加入購物車"

  }

  if(item.preorder_type === "limited"){

    if(
      !!item.deposit_required !==
      !!product.deposit_required ||

      Number(item.deposit_amount || 0) !==
      Number(product.deposit_amount || 0)
    ){

      return "訂金設定已變更，請重新加入購物車"

    }

  }

  return ""

}


// ========================================
// 提供結帳頁共用的完整驗證
// ========================================

export async function validateCartItems(cart){

  if(!cart.length){

    return {
      ok: false,
      issues: [],
      error: "購物車是空的"
    }

  }

  try{

    const { variantMap, shopMap } =
      await readCartAvailability(cart)

    const issues = []


    for(const item of cart){

      const reason = getCartItemIssue(

        item,

        variantMap.get(item.variant_id),

        shopMap

      )

      if(reason){

        issues.push({ item, reason })

      }

    }

    return {
      ok: issues.length === 0,
      issues,
      error: ""
    }

  }catch(error){

    console.error("購物車驗證失敗：", error)

    return {
      ok: false,
      issues: [],
      error: "暫時無法確認商品狀態，請稍後再試"
    }

  }

}

// ========================================
// 同步購物車庫存及官方貨態
// ========================================

export async function syncCartWithStock(showAlert = false){

  const cart = getCart()

  if(!cart.length){

    return {
      cart: [],
      removedItems: [],
      adjustedItems: [],
      issues: [],
      error: "",
      changed: false
    }

  }

  const originalSnapshot = JSON.stringify(cart)

  let variantMap
  let shopMap

  try{

    const result =
      await readCartAvailability(cart)

    variantMap = result.variantMap
    shopMap = result.shopMap

  }catch(error){

    console.error("購物車同步失敗：", error)

    return {
      cart: getCart(),
      removedItems: [],
      adjustedItems: [],
      issues: [],
      error: "暫時無法確認商品狀態，請稍後再試",
      changed: false
    }

  }


  // 避免同步期間購物車已被其他操作修改

  if(JSON.stringify(getCart()) !== originalSnapshot){

    return {
      cart: getCart(),
      removedItems: [],
      adjustedItems: [],
      issues: [],
      error: "購物車已變更，請重新確認",
      changed: false
    }

  }


  const removedItems = []
  const adjustedItems = []
  const issues = []

  const validCart = []


  for(const item of cart){

    const latest = variantMap.get(
      item.variant_id
    )

    const product = latest?.product


    const isShopProduct = !!(

      item.shop_id ||
      product?.shop_id

    )


    // ====================================
    // 官方商城商品：保留並標示原因
    // ====================================

    if(isShopProduct){

      const reason = getCartItemIssue(

        item,
        latest,
        shopMap

      )

      if(reason){

        issues.push({
          item,
          reason
        })

      }

      validCart.push(item)

      continue

    }


    // ====================================
    // 精選代購：保留原本庫存同步方式
    // ====================================

    const stock = Number(
      latest?.stock || 0
    )

    const isValid =
      !!latest &&
      latest.is_active === true &&
      product?.is_active === true &&
      stock > 0


    if(!isValid){

      removedItems.push(item)

      continue

    }


    if(Number(item.quantity || 0) > stock){

      adjustedItems.push({

        ...item,

        oldQuantity: Number(
          item.quantity || 0
        ),

        newQuantity: stock

      })

      validCart.push({

        ...item,
        quantity: stock

      })

      continue

    }

    validCart.push(item)

  }


  const changed =
    removedItems.length > 0 ||
    adjustedItems.length > 0


  if(changed){

    saveCart(validCart)

    if(showAlert){

      let message = ""

      if(removedItems.length){

        const names = removedItems
          .map(item =>
            `${item.product_name} / ${item.variant}`
          )
          .join("\n")

        message +=
          "以下商品已無庫存或已下架，" +
          "已自動從購物車移除：\n" +
          names

      }


      if(adjustedItems.length){

        const names = adjustedItems
          .map(item =>
            `${item.product_name} / ${item.variant}：` +
            `${item.oldQuantity} → ${item.newQuantity}`
          )
          .join("\n")

        if(message) message += "\n\n"

        message +=
          "以下商品因庫存不足，" +
          "已自動調整數量：\n" +
          names

      }

      if(message) alert(message)

    }

  }


  return {
    cart: validCart,
    removedItems,
    adjustedItems,
    issues,
    error: "",
    changed
  }

}



// ⭐ 刪除
export async function removeFromCart(index){
  let cart = getCart()

  if(index < 0 || index >= cart.length) return

  cart.splice(index, 1)   // ⭐ 你漏掉這行

  saveCart(cart)
  await renderCart()
}

// ⭐ 數量變更
export async function changeQty(index, delta){
  let cart = getCart()

  if(!cart[index]) return

  cart[index].quantity += delta

  if(cart[index].quantity <= 0){
    cart.splice(index, 1)
  }

  saveCart(cart)
  await renderCart()
}



// ⭐ render 購物車
export async function renderCart(){

  const syncResult = await syncCartWithStock(false)
  const cart = syncResult.cart

  const items = document.getElementById("cartItems")
  const totalDiv = document.getElementById("cartTotal")
  const count = document.getElementById("cartCount")

  if(!items) return

    items.innerHTML = ""

  if(!cart.length){
    items.innerHTML = `<div style="color:#666;">購物車目前沒有商品</div>`
    count.innerText = 0
    totalDiv.innerHTML = `<b>本次結帳金額：$0</b>`
    return
  }

  // ⭐ 先算整車總金額
  let total = 0
  let hasLimitedDeposit = false
  let limitedDepositAmount = 0

  for(const cartItem of cart){
    if(cartItem.preorder_type === "limited" && cartItem.deposit_required){
      hasLimitedDeposit = true
      limitedDepositAmount = Number(cartItem.deposit_amount || 0)
    }else{
      total += Number(cartItem.checkout_price || 0) * Number(cartItem.quantity || 0)
    }
  }

  if(hasLimitedDeposit){
    total += limitedDepositAmount
  }

  // ⭐ 再 render 每筆商品
// ⭐ 再 render 每筆商品
cart.forEach((item, index)=>{

  const issue = syncResult.issues?.find(
    entry => entry.item === item
  )

  const isLimitedDeposit =
    item.preorder_type === "limited" && item.deposit_required

    items.innerHTML += `
      <div class="cart-item">
       <div><b>${escapeHtml(item.product_name || "")}</b></div>
<div>${escapeHtml(item.variant || "")}</div>

${
  issue
    ? `
      <div style="
        background:#F9E1E1;
        color:#A12424;
        padding:8px 10px;
        margin:8px 0;
        border-radius:6px;
        font-size:12px;
        line-height:1.6;
      ">
        ⚠️ ${escapeHtml(issue.reason)}
      </div>
    `
    : ""
}

        <div style="font-size:12px;color:#666;">
          ${item.preorder_type === "limited" ? "限量預購" : "一般預購"}
        </div>

        <div style="margin:6px 0;font-size:13px;">
        商品原價：$${Number(item.original_price || 0)}
${
  isLimitedDeposit
    ? `<br>本次收款：整單訂金 $${Number(item.deposit_amount || 0)}`
    : `<br>本次收款：$${Number(item.checkout_price || 0)}`
}
        </div>

        <button onclick="window.changeQty(${index}, -1)">➖</button>
        ${item.quantity}
        <button onclick="window.changeQty(${index}, 1)">➕</button>

        <br>
        ${
          isLimitedDeposit
            ? `小計：整單只收一次訂金`
            : `小計：$${Number(item.checkout_price || 0) * Number(item.quantity || 0)}`
        }

        <button onclick="window.removeFromCart(${index})">❌</button>
      </div>
    `
  })

 count.innerText = cart.reduce((sum, i) => sum + Number(i.quantity || 0), 0)
  const warning = syncResult.error ||
  (
    syncResult.issues?.length
      ? "購物車內有無法購買的商品，請先調整或移除。"
      : ""
  )

totalDiv.innerHTML = `

  ${
    warning
      ? `
        <div style="
          color:#A12424;
          font-size:12px;
          line-height:1.6;
          margin-bottom:8px;
        ">
          ${escapeHtml(warning)}
        </div>
      `
      : ""
  }

  <b>本次結帳金額：$${total}</b>

`
}
// ⭐ toggle cart
export async function toggleCart(){
  const panel = document.getElementById("cartPanel")

  const willOpen = panel.style.display !== "flex"

  if(willOpen){
    await syncCartWithStock(true)
    await renderCart()

    panel.style.display = "flex"
    return
  }

  panel.style.display = "none"
}

// ⭐ 對外掛 window（給 HTML onclick 用）
window.changeQty = changeQty
window.removeFromCart = removeFromCart
window.toggleCart = toggleCart

export async function goCheckout(){

  const result =
    await syncCartWithStock(true)

  if(result.error){

    alert(result.error)

    return

  }

  if(!result.cart.length){

    await renderCart()

    alert("購物車內已沒有可結帳商品")

    return

  }

  if(result.issues?.length){

    await renderCart()

    const message = result.issues
      .map(({ item, reason }) =>

        `${item.product_name} / ${item.variant}\n${reason}`

      )
      .join("\n\n")

    alert(
      "以下商品目前無法結帳：\n\n" +
      message +
      "\n\n請先調整數量或移除商品。"
    )

    return

  }

  window.location.href = "./checkout.html"

}
// ⭐ 給 HTML onclick 用
window.goCheckout = goCheckout