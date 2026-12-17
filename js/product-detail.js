import { supabase } from "./supabase.js"
import { addToCart, renderCart } from "./cart.js"


// ======================================
// HTML 安全處理
// ======================================

function escapeHtml(str){
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function safeImageUrl(url){

  const str = String(url || "").trim()

  if(!str){
    return "https://via.placeholder.com/300"
  }

  if(
    str.startsWith("http://") ||
    str.startsWith("https://") ||
    str.startsWith("/")
  ){
    return str
  }

  return "https://via.placeholder.com/300"
}

function safeAttr(str){
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}


// ======================================
// 倒數計時
// ======================================

function getCountdownText(deadline){

  if(!deadline) return ""

  const target = new Date(deadline).getTime()
  const now = Date.now()
  const diff = target - now

  if(diff <= 0){
    return "已結單"
  }

  const totalSeconds = Math.floor(diff / 1000)

  const days = Math.floor(totalSeconds / 86400)

  const hours = Math.floor(
    (totalSeconds % 86400) / 3600
  )

  const minutes = Math.floor(
    (totalSeconds % 3600) / 60
  )

  const seconds = totalSeconds % 60

  if(days > 0){
    return `剩餘 ${days}天 ${hours}時 ${minutes}分 ${seconds}秒`
  }

  return `剩餘 ${hours}時 ${minutes}分 ${seconds}秒`
}


function formatDeadline(deadline){

  if(!deadline) return ""

  return new Date(deadline).toLocaleString("zh-TW", {
    year:"numeric",
    month:"2-digit",
    day:"2-digit",
    hour:"2-digit",
    minute:"2-digit",
    hour12:false
  })
}


// ======================================
// 官方商城販售狀態判斷
// ======================================

function getShopBlockReason(product){

  if(!product?.shop_id) return ""

  if(product.is_active !== true){
    return "此商品已下架"
  }

  if(
    !currentShop ||
    currentShop.id !== product.shop_id ||
    currentShop.is_active !== true
  ){
    return "此商城尚未開放"
  }

  if(product.source_status === "sold_out"){
    return "官方已售完"
  }

  if(
    !["in_stock", "preorder"]
      .includes(product.source_status)
  ){
    return "官方貨態確認中"
  }

  if(product.preorder_deadline){

    const deadline = new Date(
      product.preorder_deadline
    ).getTime()

    if(!Number.isFinite(deadline)){
      return "結單時間確認中"
    }

    if(deadline <= Date.now()){
      return "此商品已結單"
    }

  }else if(product.source_status === "preorder"){

    return "結單時間確認中"

  }

  return ""

}


// ======================================
// 官方商城商品規格判斷
// ======================================

function isShopVariantAvailable(product, variant){

  if(!product.shop_id) return true

  if(getShopBlockReason(product)){
    return false
  }

  if(variant.is_active !== true){
    return false
  }

  if(Number(variant.stock || 0) <= 0){
    return false
  }

  if(
    !["in_stock", "preorder"]
      .includes(variant.source_status)
  ){
    return false
  }

  const price = Number(variant.price)

  if(
    !Number.isFinite(price) ||
    price <= 0
  ){
    return false
  }

  return true

}


// ======================================
// 商品貨態標籤
// ======================================

function getDetailProductBadge(product){

  if(!product.shop_id) return null

  const reason = getShopBlockReason(product)

  if(reason){

    return {
      label: reason,
      className: "source-blocked"
    }

  }

  if(product.source_status === "preorder"){

    return {
      label: "官方預購中",
      className: "source-preorder"
    }

  }

  return {
    label: "官方有貨",
    className: "source-in-stock"
  }

}

// ======================================
// 初始化
// ======================================

const params = new URLSearchParams(window.location.search)

const id = params.get("id")

let currentProduct = null
let currentShop = null
let detailCountdownTimer = null

loadProduct()
renderCart()


// ======================================
// 載入商品
// ======================================

async function loadProduct(){

  const { data:product } = await supabase
    .from("products")
    .select("*")
    .eq("id",id)
    .eq("is_active",true)
    .single()

  if(!product){

    const container = document.getElementById("productDetail")

    container.innerHTML = `
      <div style="padding:30px;color:#666;">
        此商品已下架或不存在
      </div>
    `

    return
  }

  currentProduct = product


  // ======================================
// 確認商品所屬商城
// ======================================

currentShop = null

if(product.shop_id){

  const { data: shop, error: shopError } =
    await supabase
      .from("shops")
      .select("id, name, slug, is_active")
      .eq("id", product.shop_id)
      .eq("is_active", true)
      .maybeSingle()

  if(shopError || !shop){

    document.getElementById(
      "productDetail"
    ).innerHTML = `
      <div class="tb-detail-soldout">
        此商城尚未開放或暫停服務
      </div>
    `

    return

  }

  currentShop = shop

  const backBtn = document.getElementById(
    "detailBackBtn"
  )

  if(backBtn){

    backBtn.textContent =
      `← 返回 ${shop.name} 商城`

  }

}

  // 取得商品規格

  const { data:variants } = await supabase
    .from("product_variants")
    .select("*")
    .eq("product_id",id)
    .eq("is_active",true)


  // 取得商品圖片

  const { data:images } = await supabase
    .from("product_images")
    .select("*")
    .eq("product_id",id)
    .order("sort_order")


  // ======================================
  // 尺寸排序
  // ======================================

  const sizeOrder = {
    "XXS Size":1,
    "XS Size":2,
    "S Size":3,
    "M Size":4,
    "L Size":5,
    "XL Size":6,
    "XXL Size":7,
    "2XL Size":7,
    "3XL Size":8
  }


const safeVariants = (variants || [])

  .filter(v => Number(v.stock || 0) > 0)

  .filter(v =>
    isShopVariantAvailable(product, v)
  )

  .sort((a,b)=>{

      // 先照品名 / 款式排序

      const aGroup = String(a.group_name || "").trim()
      const bGroup = String(b.group_name || "").trim()

      const groupCompare = aGroup.localeCompare(
        bGroup,
        "zh-Hant",
        {
          numeric:true,
          sensitivity:"base"
        }
      )

      if(groupCompare !== 0){
        return groupCompare
      }


      // 同品名底下照尺寸排序

      const aName = String(a.name || "").trim()
      const bName = String(b.name || "").trim()

      const aOrder = sizeOrder[aName] ?? 999
      const bOrder = sizeOrder[bName] ?? 999

      if(aOrder !== bOrder){
        return aOrder - bOrder
      }


      // 非標準尺寸照文字排序

      return aName.localeCompare(
        bName,
        "zh-Hant",
        {
          numeric:true,
          sensitivity:"base"
        }
      )

    })


  // ======================================
  // 新舊規格相容
  // ======================================

  const hasVariantGroups = safeVariants.some(v =>
    String(v.group_name || "").trim()
  )


  const variantGroups = [
    ...new Set(
      safeVariants
        .map(v => String(v.group_name || "").trim())
        .filter(Boolean)
    )
  ]


  const hasLegacyVariants = safeVariants.some(v =>
    !String(v.group_name || "").trim()
  )


  // ======================================
  // 商品圖片
  // ======================================

  const safeImages = (images || []).map((img,index)=>({

    ...img,

    safe_url:safeImageUrl(img.image_url),

    safe_label:escapeHtml(
      (img.image_label && img.image_label.trim())
        ? img.image_label
        : `圖${index + 1}`
    )

  }))


  // ======================================
  // 商品內容
  // ======================================

  const safeProductName = escapeHtml(product.name)

  const safePreorderNote = escapeHtml(product.preorder_note)

  const safeShippingMethod = escapeHtml(product.shipping_method)

  const safePaymentMethod = escapeHtml(product.payment_method)

  const safeDescription = escapeHtml(product.description)


const showCountdown =
  !!product.preorder_deadline &&
  (
    product.display_status === "current" ||
    (
      product.shop_id &&
      product.source_status === "preorder"
    )
  )

const shopBlockReason =
  getShopBlockReason(product)

const productBadge =
  getDetailProductBadge(product)

const unavailableText =
  shopBlockReason ||
  (
    product.shop_id
      ? "目前沒有可購買的規格"
      : "此商品目前已售完"
  )


  const countdownText = showCountdown
    ? getCountdownText(product.preorder_deadline)
    : ""


  const deadlineText = showCountdown
    ? formatDeadline(product.preorder_deadline)
    : ""


  // ======================================
  // 商品畫面
  // ======================================

  const container = document.getElementById("productDetail")

  container.innerHTML = `

    <div class="tb-detail-grid">


      <!-- =================================
           左側商品圖片
           ================================= -->

      <section class="tb-detail-gallery">

        <div class="tb-detail-main-image">

          <img
            id="mainImg"
            src="${safeAttr(
              safeImages[0]?.safe_url ||
              "https://via.placeholder.com/300"
            )}"
            alt="${safeProductName}"
            decoding="async"
          >

          <div id="mainImgLabel">

            ${safeImages[0]?.safe_label || "圖一"}

          </div>

        </div>


        ${
          safeImages.length
            ? `

              <div id="thumbList"
                   class="tb-detail-thumbs">

                ${safeImages.map((img,index)=>`

                  <button
                    type="button"
                    class="tb-detail-thumb${index === 0 ? " selected" : ""}"
                    aria-pressed="${index === 0}"
                    aria-label="${img.safe_label}"
                  >

                    <img
                      src="${safeAttr(img.safe_url)}"

                      data-image-url="${safeAttr(img.safe_url)}"

                      data-image-label="${img.safe_label}"

                      alt="${img.safe_label}"

                      loading="lazy"
                      decoding="async"
                    >

                    <span title="${img.safe_label}">

                      ${img.safe_label}

                    </span>

                  </button>

                `).join("")}

              </div>

            `
            : ""
        }

      </section>


      <!-- =================================
           右側商品資訊
           ================================= -->

      <section class="tb-detail-info">


<!-- 所屬官方商城 -->

${
  currentShop
    ? `
      <a class="tb-detail-shop-link"
         href="shop.html?brand=${encodeURIComponent(currentShop.slug)}">

        ♡ ${escapeHtml(currentShop.name)} 商城代購

      </a>
    `
    : ""
}

<!-- 商品名稱 -->

<h2>${safeProductName}</h2>


        <!-- 商品狀態 -->

        <div class="tb-detail-badges">

          <span class="tb-detail-badge ${
            product.preorder_type === "limited"
              ? "limited"
              : product.preorder_type === "instock"
              ? "instock"
              : "normal"
          }">

            ${
              product.preorder_type === "limited"
                ? "限量預購"
                : product.preorder_type === "instock"
                ? "現貨"
                : "一般預購"
            }

          </span>


<!-- 官方商城貨態 -->

${
  productBadge
    ? `
      <span class="tb-detail-badge ${productBadge.className}">
        ${escapeHtml(productBadge.label)}
      </span>
    `
    : ""
}

          <!-- 二補設定 -->

          <span class="tb-detail-payment ${
            product.second_payment_rule === "required"
              ? "required"
              : product.second_payment_rule === "possible"
              ? "possible"
              : "none"
          }">

            ${
              product.second_payment_rule === "required"
                ? "需二補"
                : product.second_payment_rule === "possible"
                ? "若運送過程中產生額外超出的費用需二補"
                : "不用二補"
            }

          </span>

        </div>


        <!-- 結單倒數 -->

        ${
          showCountdown
            ? `

              <div
                id="detailCountdownBox"
                class="detail-countdown-box"
                data-deadline="${safeAttr(product.preorder_deadline)}"
              >

                <span class="detail-countdown-label">
                  ⏰ 限時填單
                </span>

                <span
                  id="detailCountdownText"
                  class="detail-countdown-text"
                >
                  ${countdownText}
                </span>

                <span class="detail-countdown-deadline">
                  結單：${deadlineText}
                </span>

              </div>

            `
            : ""
        }


        <!-- 商品規格 -->

        <div class="tb-detail-selection">

          ${
            safeVariants.length > 0

              ? hasVariantGroups

                ? `

                  <!-- 新版分組規格 -->

                  <label for="variantGroupSelect">
                    選擇品名 / 款式
                  </label>

                  <select id="variantGroupSelect">

                    ${variantGroups.map(group=>`

                      <option value="${safeAttr(group)}">

                        ${escapeHtml(group)}

                      </option>

                    `).join("")}

                    ${
                      hasLegacyVariants
                        ? `

                          <option value="__legacy__">
                            其他規格
                          </option>

                        `
                        : ""
                    }

                  </select>


                  <label for="variantSelect">
                    選擇規格
                  </label>

                  <select id="variantSelect"></select>

                `

                : `

                  <!-- 舊版規格 -->

                  <label for="variantSelect">
                    選擇規格
                  </label>

                  <select id="variantSelect">

                    ${safeVariants.map(v=>`

                      <option
                        value="${Number(v.price || 0)}"

                        data-stock="${Number(v.stock || 0)}"

                        data-variant-name="${safeAttr(v.name)}"

                        data-variant-id="${safeAttr(v.id)}"
                      >

                        ${escapeHtml(v.name)}
                        - TWD $${Number(v.price || 0)}
                        ${
  product.shop_id
    ? ""
    : `（庫存：${Number(v.stock || 0)}）`
}

                      </option>

                    `).join("")}

                  </select>

                `

              : `

<div class="tb-detail-soldout">
  ${escapeHtml(unavailableText)}
</div>

              `
          }


          <!-- 庫存 -->

          <div id="stockInfo"></div>


          <!-- 商品價格 -->

          <div id="price" aria-live="polite"></div>

        </div>


        <!-- 加入購物車 -->

        ${
          safeVariants.length > 0

            ? `

              <button
                id="addDetailBtn"
                class="btn-primary tb-detail-add"
                type="button"
              >
                加入購物車
              </button>

            `

            : `

<button
  class="btn-primary tb-detail-add"
  type="button"
  disabled
>
  ${
    product.shop_id
      ? escapeHtml(unavailableText)
      : "已售完"
  }
</button>

            `
        }


        <!-- 商品描述 -->

        <div class="tb-detail-description">${safeDescription}</div>

      </section>


      <!-- =================================
           商品購買相關說明
           ================================= -->

      <section class="tb-detail-notes">

        <div>

          <h4>預購說明</h4>

          <p>${safePreorderNote}</p>

        </div>

        <div>

          <h4>運送方式</h4>

          <p>${safeShippingMethod}</p>

        </div>

        <div>

          <h4>付款方式</h4>

          <p>${safePaymentMethod}</p>

        </div>

      </section>

    </div>

  `


  // ======================================
  // 啟動倒數計時
  // ======================================

  if(showCountdown){
    startDetailCountdown(product.preorder_deadline)
  }


  // ======================================
  // 圖片點擊事件
  // ======================================

  const thumbList = document.getElementById("thumbList")

  if(thumbList){

    thumbList.querySelectorAll("button").forEach(button=>{

      button.addEventListener("click",()=>{

        const img = button.querySelector("img")

        changeImage(
          img.dataset.imageUrl || "",
          img.dataset.imageLabel || "",
          img
        )

      })

    })

  }


  // ======================================
  // 根據品名 / 款式產生規格
  // ======================================

  function renderVariantOptionsForGroup(){

    const groupSelect =
      document.getElementById("variantGroupSelect")

    const variantSelect =
      document.getElementById("variantSelect")

    if(!groupSelect || !variantSelect) return


    const selectedGroup = groupSelect.value

    let filteredVariants = []


    if(selectedGroup === "__legacy__"){

      // 舊格式規格

      filteredVariants = safeVariants.filter(v =>
        !String(v.group_name || "").trim()
      )

    }else{

      // 新格式規格

      filteredVariants = safeVariants.filter(v =>
        String(v.group_name || "").trim() === selectedGroup
      )

    }


    variantSelect.innerHTML = filteredVariants.map(v=>`

      <option
        value="${Number(v.price || 0)}"

        data-stock="${Number(v.stock || 0)}"

        data-variant-name="${safeAttr(v.name)}"

        data-variant-id="${safeAttr(v.id)}"
      >

        ${escapeHtml(v.name)}
        - TWD $${Number(v.price || 0)}
${
  product.shop_id
    ? ""
    : `（庫存：${Number(v.stock || 0)}）`
}

      </option>

    `).join("")


    updatePrice()

  }


  // ======================================
  // 加入購物車事件
  // ======================================

  const addDetailBtn =
    document.getElementById("addDetailBtn")

  if(addDetailBtn){

    addDetailBtn.addEventListener(
      "click",
      addDetailToCart
    )

  }


  // ======================================
  // 規格選擇事件
  // ======================================

  const variantGroupSelect =
    document.getElementById("variantGroupSelect")

  const variantSelect =
    document.getElementById("variantSelect")


  if(variantGroupSelect){

    // 新格式商品

    renderVariantOptionsForGroup()

    variantGroupSelect.addEventListener("change",()=>{

      renderVariantOptionsForGroup()

    })

  }else{

    // 舊格式商品

    updatePrice()

  }


  if(variantSelect){

    variantSelect.addEventListener(
      "change",
      updatePrice
    )

  }

}


// ======================================
// 切換商品圖片
// ======================================

window.changeImage = function(url,label,el){

  const mainImg =
    document.getElementById("mainImg")

  const mainImgLabel =
    document.getElementById("mainImgLabel")


  if(mainImg){

    mainImg.src = url

  }


  if(mainImgLabel){

    mainImgLabel.textContent = label || ""

  }


  document
    .querySelectorAll("#thumbList button")
    .forEach(button=>{

      const selected =
        button === el?.closest("button")

      button.classList.toggle("selected",selected)

      button.setAttribute(
        "aria-pressed",
        String(selected)
      )

    })

}


// ======================================
// 更新商品價格及庫存
// ======================================

function updatePrice(){

  const select =
    document.getElementById("variantSelect")

  if(!select) return


  const option = select.options[select.selectedIndex]


  const priceEl =
    document.getElementById("price")

  const stockEl =
    document.getElementById("stockInfo")


  if(!option){

    if(priceEl){
      priceEl.innerText = ""
    }

    if(stockEl){
      stockEl.innerText = ""
    }

    return

  }


  const price = Number(option.value)

  const stock = Number(option.dataset.stock || 0)


  if(priceEl){

    priceEl.innerText = `TWD $${price}`

  }


  if(stockEl){

    stockEl.innerText = currentProduct?.shop_id

  ? (
      stock > 0
        ? "目前可接受代購"
        : "目前暫停接單"
    )

  : `目前庫存：${stock}`

    if(stock <= 0){

      stockEl.style.color = "#c62828"

    }else{

      stockEl.style.color = "#666"

    }

  }

}


// ======================================
// 加入購物車
// ======================================

window.addDetailToCart = async function(){

  const select =
    document.getElementById("variantSelect")

  if(!select){

    alert("請先選擇規格")
    return

  }


  const option = select.options[select.selectedIndex]


  if(!option){

    alert("請先選擇規格")
    return

  }


  const originalPrice = Number(select.value)


  const groupSelect =
    document.getElementById("variantGroupSelect")


  const groupName =
    groupSelect && groupSelect.value !== "__legacy__"
      ? groupSelect.value
      : ""


  const pureVariantName =
    option.dataset.variantName || option.text


  const variantName =
    groupName
      ? `${groupName} ${pureVariantName}`
      : pureVariantName


  const variantId = option.dataset.variantId

  const stock = Number(option.dataset.stock || 0)


  if(stock <= 0){

    alert("此規格目前無庫存")
    return

  }


// ======================================
// 官方商城商品即時驗證
// ======================================

if(currentProduct?.shop_id){

  try{

    // 重新取得商品最新狀態

    const { data: latestProduct, error: productError } =
      await supabase
        .from("products")
        .select("*")
        .eq("id", id)
        .eq("is_active", true)
        .maybeSingle()

    if(productError) throw productError

    if(!latestProduct){

      alert("此商品已下架")
      return

    }

    if(
      latestProduct.shop_id !==
      currentProduct.shop_id
    ){

      alert("商品資料已更新，請重新整理頁面")
      return

    }


    // 重新確認商城是否公開

    const { data: latestShop, error: shopError } =
      await supabase
        .from("shops")
        .select("id, name, slug, is_active")
        .eq("id", latestProduct.shop_id)
        .eq("is_active", true)
        .maybeSingle()

    if(shopError) throw shopError

    currentShop = latestShop

    const reason =
      getShopBlockReason(latestProduct)

    if(reason){

      alert(reason)
      return

    }


    // 重新確認選擇的規格

    const { data: latestVariant, error: variantError } =
      await supabase
        .from("product_variants")
        .select("*")
        .eq("id", variantId)
        .eq("product_id", id)
        .eq("is_active", true)
        .maybeSingle()

    if(variantError) throw variantError

    if(
      !latestVariant ||
      !isShopVariantAvailable(
        latestProduct,
        latestVariant
      )
    ){

      alert(
        "此規格目前無法購買，請重新整理頁面"
      )

      return

    }


    // 價格、庫存及付款設定變動時要求重新確認

    if(
      Number(latestVariant.price) !== originalPrice ||
      Number(latestVariant.stock) !== stock ||
      latestVariant.name !== pureVariantName ||
      String(latestVariant.group_name || "").trim()
        !== groupName ||
      latestProduct.name !== currentProduct.name ||
      latestProduct.preorder_type
        !== currentProduct.preorder_type ||
      !!latestProduct.deposit_required
        !== !!currentProduct.deposit_required ||
      Number(latestProduct.deposit_amount || 0)
        !== Number(currentProduct.deposit_amount || 0)
    ){

      alert(
        "商品資訊已更新，請重新整理頁面後再購買"
      )

      return

    }

    currentProduct = latestProduct

  }catch(error){

    console.error(
      "商城商品驗證失敗：",
      error
    )

    alert(
      "暫時無法確認商品狀態，請稍後再試"
    )

    return

  }

}

  // 等待購物車實際執行結果

const ok = await addToCart({

    product_id:id,

    shop_id:currentProduct?.shop_id || null,

    product_name:currentProduct?.name || "",

    variant_id:String(variantId || ""),

    variant:String(variantName || ""),

    original_price:originalPrice,

    checkout_price:originalPrice,

    preorder_type:currentProduct?.preorder_type || "normal",

    deposit_required:!!currentProduct?.deposit_required,

    deposit_amount:Number(
      currentProduct?.deposit_amount || 0
    ),

    stock:stock

  })


  if(ok){

    alert("已加入購物車")

  }

}


// ======================================
// 啟動商品結單倒數
// ======================================

function startDetailCountdown(deadline){

  if(detailCountdownTimer){

    clearInterval(detailCountdownTimer)

  }


  function update(){

    const textEl =
      document.getElementById("detailCountdownText")

    const box =
      document.getElementById("detailCountdownBox")


    if(!textEl || !box) return


    const text = getCountdownText(deadline)

    textEl.textContent = text


    if(text === "已結單"){

      if(currentProduct?.shop_id){

  const addBtn = document.getElementById(
    "addDetailBtn"
  )

  if(addBtn){

    addBtn.disabled = true

    addBtn.textContent = "已結單"

  }

  document.getElementById(
    "variantSelect"
  )?.setAttribute("disabled", "")

  document.getElementById(
    "variantGroupSelect"
  )?.setAttribute("disabled", "")

}

      box.style.background = "#f3f4f6"

      box.style.borderColor = "#d1d5db"

      textEl.style.color = "#6b7280"


      clearInterval(detailCountdownTimer)

      detailCountdownTimer = null

    }

  }


  detailCountdownTimer = setInterval(update,1000)

  update()

}


// ======================================
// 返回首頁
// ======================================

window.goBackHome = function(){

  if(currentShop?.slug){

    window.location.href =
      "./shop.html?brand=" +
      encodeURIComponent(currentShop.slug)

    return

  }

  if(currentProduct?.shop_id){

    window.location.href =
      "./index.html?tab=official"

    return

  }

  window.location.href = "./index.html"

}