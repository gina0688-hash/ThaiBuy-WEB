import { supabase } from "./supabase.js"
import { renderCart } from "./cart.js"


// ========================================
// 01. 基本設定
// ========================================

const PAGE_SIZE = 24
const FETCH_SIZE = 100

const $ = id => document.getElementById(id)

let currentShop = null
let isPreviewMode = false
let shopProducts = []
let variantMap = new Map()

let currentPage = 1
let currentKeyword = ""
let currentCategory = "all"
let currentAvailability = "all"
let currentSort = "default"

let renderVersion = 0


// ========================================
// 02. 共用工具
// ========================================

function escapeHtml(value){

  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")

}


function safeImageUrl(value){

  const str = String(value || "").trim()

  if(!str) return ""

  try{

    const url = new URL(
      str,
      window.location.href
    )

    if(
      url.protocol === "https:" ||
      url.protocol === "http:"
    ){
      return url.href
    }

  }catch(error){

    console.warn("無效圖片網址", str)

  }

  return ""

}


function normalizeText(value){

  return String(value || "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()

}


function formatPrice(value){

  return Number(value).toLocaleString("zh-TW")

}


function formatDeadline(value){

  if(!value) return ""

  const date = new Date(value)

  if(Number.isNaN(date.getTime())){
    return ""
  }

  return new Intl.DateTimeFormat("zh-TW", {

    timeZone: "Asia/Taipei",

    year: "numeric",
    month: "2-digit",
    day: "2-digit",

    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"

  }).format(date)

}


// ========================================
// 03. 官方貨態及販售狀態
// ========================================

function isDeadlineEnded(product){

  if(!product.preorder_deadline){

    return product.source_status === "preorder"

  }

  const deadline =
    new Date(product.preorder_deadline).getTime()

  if(!Number.isFinite(deadline)){
    return true
  }

  return deadline <= Date.now()

}


function isVariantAvailable(variant){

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
    variant.price == null ||
    !Number.isFinite(price) ||
    price <= 0
  ){
    return false
  }

  return true

}


function getProductVariants(product){

  return variantMap.get(product.id) || []

}


function isProductAvailable(product){

if(
  !isPreviewMode &&
  product.is_active !== true
){
  return false
}

  if(
    !["in_stock", "preorder"]
      .includes(product.source_status)
  ){
    return false
  }

  if(isDeadlineEnded(product)){
    return false
  }

  return getProductVariants(product)
    .some(isVariantAvailable)

}


function getProductStatus(product){

  const variants = getProductVariants(product)
    .filter(v => v.is_active === true)

  if(
    product.source_status === "sold_out" ||
    (
      variants.length > 0 &&
      variants.every(
        v => v.source_status === "sold_out"
      )
    )
  ){

    return {
      label: "SOLD OUT",
      className: "sold_out"
    }

  }


  if(
    !["in_stock", "preorder"]
      .includes(product.source_status)
  ){

    return {
      label: "貨態確認中",
      className: "unknown"
    }

  }


  if(isDeadlineEnded(product)){

    return {
      label: product.preorder_deadline
        ? "已結單"
        : "結單時間確認中",

      className: "ended"
    }

  }


  if(!isProductAvailable(product)){

    return {
      label: "暫停販售",
      className: "unavailable"
    }

  }


  if(product.source_status === "preorder"){

    return {
      label: "限時預購",
      className: "preorder"
    }

  }


  return {
    label: "持續預購",
    className: "in_stock"
  }

}


// ========================================
// 04. 商品價格
// ========================================

function getProductPrice(product){

  const activeVariants =
    getProductVariants(product)
      .filter(v => v.is_active === true)

  const availableVariants =
    activeVariants.filter(isVariantAvailable)

  const variants = availableVariants.length
    ? availableVariants
    : activeVariants


  const prices = variants
    .filter(v => v.price != null)
    .map(v => Number(v.price))
    .filter(
      price => Number.isFinite(price) && price > 0
    )


  if(prices.length === 0){

    return "價格確認中"

  }


  const minPrice = Math.min(...prices)
  const maxPrice = Math.max(...prices)


  if(minPrice === maxPrice){

    return `NT$ ${formatPrice(minPrice)}`

  }


  return (
    `NT$ ${formatPrice(minPrice)}` +
    ` ～ ${formatPrice(maxPrice)}`
  )

}


// ========================================
// 管理員預覽權限驗證
// ========================================

async function checkPreviewPermission(){

  const params = new URLSearchParams(
    window.location.search
  )

  if(params.get("preview") !== "1"){
    return false
  }

  const { data: { user }, error: userError } =
    await supabase.auth.getUser()

  if(userError || !user){

    throw new Error(
      "請先登入管理員帳號"
    )

  }

  const { data, error } = await supabase
    .rpc("is_smart_product_admin")

  if(error || data !== true){

    throw new Error(
      "您沒有商城預覽權限"
    )

  }

  return true

}

// ========================================
// 05. 載入指定商城
// ========================================
// ========================================
// 載入指定商城
// ========================================

async function loadShop(){

  const params = new URLSearchParams(
    window.location.search
  )

  const slug = params.get("brand")

  if(!slug){

    throw new Error("未指定商城")

  }

  isPreviewMode =
    await checkPreviewPermission()


  let query = supabase
    .from("shops")
    .select(`
      id,
      name,
      slug,
      cover_image_url,
      description,
      is_active
    `)
    .eq("slug", slug)


  // 一般客人只能讀取已公開商城

  if(!isPreviewMode){

    query = query.eq("is_active", true)

  }


  const { data, error } =
    await query.maybeSingle()


  if(error) throw error

  if(!data){

    throw new Error(
      "此商城尚未開放或已暫停服務"
    )

  }

  currentShop = data

  renderShopInfo()


  // 顯示管理員預覽提示

  if(isPreviewMode){

    renderPreviewNotice()

  }

}

// ========================================
// 管理員預覽提示
// ========================================

function renderPreviewNotice(){

  document.body.classList.add(
    "tb-preview-mode"
  )

  const notice = document.createElement("div")

  notice.className = "tb-preview-notice"

  notice.innerHTML = `

    <div class="tb-preview-title">
      👁 管理員預覽模式
    </div>

    <div class="tb-preview-description">

      目前僅供管理員確認商城及商品畫面，
      不會變更商品上架狀態，也無法進行購買。

    </div>

  `

  document.querySelector(".tb-shop-container")
    .prepend(notice)


  const backLink = document.querySelector(
    ".tb-shop-breadcrumb a"
  )

  if(backLink){

    backLink.href = "admin-products.html"

    backLink.textContent = "← 返回商品管理"

  }

}


// ========================================
// 06. 顯示商城品牌資訊
// ========================================

function renderShopInfo(){

  $("shopName").textContent =
    currentShop.name || ""

  $("shopBreadcrumbName").textContent =
    currentShop.name || ""

  $("shopDescription").textContent =
    currentShop.description || ""

  document.title =
    `${currentShop.name}｜常駐商城代購｜ThaiBuy`


  const cover = $("shopBrandCover")

  cover.replaceChildren()

  const imageUrl = safeImageUrl(
    currentShop.cover_image_url
  )


  if(imageUrl){

    const img = document.createElement("img")

    img.src = imageUrl
    img.alt = currentShop.name || ""
    img.decoding = "async"

    img.addEventListener("error", () => {

      cover.textContent =
        currentShop.name || "ThaiBuy"

    }, { once: true })

    cover.appendChild(img)

  }else{

    cover.textContent =
      currentShop.name || "ThaiBuy"

  }

}


// ========================================
// 07. 分批載入商城商品
// ========================================

async function loadShopProducts(){

  const allProducts = []

  let offset = 0


  while(true){

    let query = supabase
      .from("products")
      .select(`
        id,
        name,
        shop_id,
        is_active,
        source_status,
        source_category,
        source_tags,
        source_preorder_end,
        preorder_deadline,
        release_date,
        sort_order,
        created_at
      `)
.eq("shop_id", currentShop.id)
      .order("sort_order", {
        ascending: true,
        nullsFirst: false
      })
      .order("created_at", {
        ascending: false
      })
      .order("id", {
        ascending: true
      })
.range(
  offset,
  offset + FETCH_SIZE - 1
)


// 非預覽模式只讀取已上架商品

if(!isPreviewMode){

  query = query.eq("is_active", true)

}

const { data, error } = await query

if(error) throw error

    const rows = data || []

    allProducts.push(...rows)


    if(rows.length < FETCH_SIZE){

      break

    }

    offset += FETCH_SIZE

  }


  shopProducts = allProducts

}


// ========================================
// 08. 分批載入商品規格
// ========================================

async function loadShopVariants(){

  const nextMap = new Map()

  const productIds =
    shopProducts.map(p => p.id)


  for(
    let i = 0;
    i < productIds.length;
    i += FETCH_SIZE
  ){

    const ids = productIds.slice(
      i,
      i + FETCH_SIZE
    )

    let offset = 0


    while(true){

      const { data, error } = await supabase
        .from("product_variants")
        .select(`
          id,
          product_id,
          price,
          stock,
          is_active,
          source_status
        `)
        .in("product_id", ids)
        .eq("is_active", true)
        .order("id", { ascending: true })
        .range(
          offset,
          offset + FETCH_SIZE - 1
        )


      if(error) throw error

      const rows = data || []


      for(const variant of rows){

        if(!nextMap.has(variant.product_id)){

          nextMap.set(
            variant.product_id,
            []
          )

        }

        nextMap.get(
          variant.product_id
        ).push(variant)

      }


      if(rows.length < FETCH_SIZE){

        break

      }

      offset += FETCH_SIZE

    }

  }


  variantMap = nextMap

}


// ========================================
// 09. 建立商品分類
// ========================================

function renderCategories(){

  const select = $("shopCategory")

  select.replaceChildren(
    new Option("全部分類", "all")
  )


  const categories = [

    ...new Set(

      shopProducts
        .map(p => String(
          p.source_category || ""
        ).trim())
        .filter(Boolean)

    )

  ].sort((a, b) =>

    a.localeCompare(b, "zh-Hant")

  )


  categories.forEach(category => {

    select.appendChild(
      new Option(category, category)
    )

  })

}


// ========================================
// 10. 商品搜尋與篩選
// ========================================

function getFilteredProducts(){

  let list = [...shopProducts]


  // 關鍵字搜尋：
  // 商品名稱、分類、藝人、CP、系列標籤

  const keywords = normalizeText(
    currentKeyword
  )
    .split(/\s+/)
    .filter(Boolean)


  if(keywords.length){

    list = list.filter(product => {

      const tags = Array.isArray(
        product.source_tags
      )
        ? product.source_tags
        : []


      const searchText = normalizeText([

        product.name,
        product.source_category,
        ...tags

      ].join(" "))


      return keywords.every(keyword =>

        searchText.includes(keyword)

      )

    })

  }


  // 商品分類

  if(currentCategory !== "all"){

    list = list.filter(product =>

      String(
        product.source_category || ""
      ).trim() === currentCategory

    )

  }


  // 販售狀態

  if(currentAvailability === "available"){

    list = list.filter(isProductAvailable)

  }else if(
    currentAvailability === "preorder"
  ){

    list = list.filter(product =>

      product.source_status === "preorder" &&
      isProductAvailable(product)

    )

  }else if(
    currentAvailability === "in_stock"
  ){

    list = list.filter(product =>

      product.source_status === "in_stock" &&
      isProductAvailable(product)

    )

  }else if(
    currentAvailability === "sold_out"
  ){

    list = list.filter(product =>

      getProductStatus(product)
        .className === "sold_out"

    )

  }


  // 最新上架

  if(currentSort === "newest"){

    list.sort((a, b) => {

      const dateA = new Date(
        a.release_date ||
        a.created_at ||
        0
      ).getTime() || 0

      const dateB = new Date(
        b.release_date ||
        b.created_at ||
        0
      ).getTime() || 0

      return dateB - dateA

    })

  }


  // 即將結單
  // 無結單日期及已結單商品排在最後

  if(currentSort === "deadline"){

    function getSortTime(product){

      if(
        product.source_status !== "preorder" ||
        !isProductAvailable(product)
      ){
        return Infinity
      }

      const time = new Date(
        product.preorder_deadline
      ).getTime()

      return Number.isFinite(time)
        ? time
        : Infinity

    }


    list.sort((a, b) => {

      const timeA = getSortTime(a)
      const timeB = getSortTime(b)

      if(timeA === timeB) return 0

      return timeA < timeB ? -1 : 1

    })

  }


  return list

}


// ========================================
// 11. 只載入目前頁面的商品圖片
// ========================================

async function loadPageImages(products){

  const imageMap = new Map()

  const ids = products.map(p => p.id)


  if(ids.length === 0){

    return imageMap

  }


  let offset = 0


  while(true){

    const { data, error } = await supabase
      .from("product_images")
      .select(`
        product_id,
        image_url,
        sort_order,
        id
      `)
      .in("product_id", ids)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true })
      .range(
        offset,
        offset + FETCH_SIZE - 1
      )


    if(error) throw error

    const rows = data || []


    for(const image of rows){

      if(!imageMap.has(image.product_id)){

        imageMap.set(
          image.product_id,
          image.image_url
        )

      }

    }


    if(rows.length < FETCH_SIZE){

      break

    }

    offset += FETCH_SIZE

  }


  return imageMap

}


// ========================================
// 12. 商品詳細頁跳轉
// ========================================

function goToProductDetail(productId){

  if(isPreviewMode) return

  window.location.href =
    "product-detail.html?id=" +
    encodeURIComponent(productId)

}


// ========================================
// 13. 建立商品卡片
// ========================================

function renderProductCard(product, imageUrl){

  const status = getProductStatus(product)

  const priceText = getProductPrice(product)

  const available = isProductAvailable(product)

  const image = safeImageUrl(imageUrl)


  const card = document.createElement("div")

  card.className =
    `product-card ${available ? "" : "soldout"}`


  const deadline =

    product.source_status === "preorder"

      ? formatDeadline(
          product.preorder_deadline
        )

      : ""


  card.innerHTML = `

    <div class="product-img-wrap">

    ${
  isPreviewMode && !product.is_active

    ? `<span class="tb-preview-product-badge">
         未上架
       </span>`

    : ""
}

      <span class="tb-shop-source-badge
                   ${status.className}">

        ${escapeHtml(status.label)}

      </span>

      ${
        image

          ? `<img
              src="${escapeHtml(image)}"
              class="product-img"
              alt="${escapeHtml(product.name)}"
              loading="lazy"
              decoding="async"
            >`

          : ""

      }

    </div>


    <div class="product-info">

      <div class="product-name">

        ${escapeHtml(product.name)}

      </div>

      <div class="product-price">

        ${escapeHtml(priceText)}

      </div>

      ${
        deadline

          ? `
            <div class="tb-shop-deadline
              ${isDeadlineEnded(product)
                ? "ended"
                : ""}">

              ⏰ 代購結單：
              ${escapeHtml(deadline)}

            </div>
          `

          : ""

      }

<button type="button"
        class="tb-shop-detail-btn"
        ${isPreviewMode ? "disabled" : ""}>

  ${isPreviewMode ? "僅供預覽" : "查看詳情"}

</button>

    </div>

  `


  const detailBtn = card.querySelector(
    ".tb-shop-detail-btn"
  )


  detailBtn.addEventListener("click", event => {

    event.stopPropagation()

    goToProductDetail(product.id)

  })


  card.addEventListener("click", () => {

    goToProductDetail(product.id)

  })


  return card

}


// ========================================
// 14. 渲染商品及分頁
// ========================================

async function renderProducts(){

  const version = ++renderVersion

  const container = $("shopProductGrid")

  const loading = $("shopProductLoading")

  const empty = $("shopEmpty")

  const pagination = $("shopPagination")


  container.replaceChildren()

  empty.hidden = true
  pagination.hidden = true
  loading.hidden = false


  try{

    const filtered = getFilteredProducts()

    const total = filtered.length

    const totalPages = Math.max(
      1,
      Math.ceil(total / PAGE_SIZE)
    )


    currentPage = Math.min(
      Math.max(currentPage, 1),
      totalPages
    )


    $("shopProductCount").textContent =
      `共 ${total} 件商品`


    if(total === 0){

      empty.textContent =
        "目前沒有符合條件的商品 ♡"

      empty.hidden = false

      return

    }


    const start =
      (currentPage - 1) * PAGE_SIZE

    const pageProducts = filtered.slice(

      start,

      start + PAGE_SIZE

    )


    const images =
      await loadPageImages(pageProducts)


    // 避免快速切換篩選時，
    // 較慢的舊查詢覆蓋最新結果

    if(version !== renderVersion){

      return

    }


    const fragment =
      document.createDocumentFragment()


    pageProducts.forEach(product => {

      const card = renderProductCard(

        product,

        images.get(product.id)

      )

      fragment.appendChild(card)

    })


    container.appendChild(fragment)


    $("shopPageInfo").textContent =
      `第 ${currentPage} / ${totalPages} 頁`


    $("shopPrevPage").disabled =
      currentPage <= 1

    $("shopNextPage").disabled =
      currentPage >= totalPages


    pagination.hidden = totalPages <= 1


  }catch(error){

    if(version !== renderVersion){

      return

    }


    console.error(
      "商城商品載入失敗：",
      error
    )


    empty.textContent =
      "商品載入失敗，請重新整理頁面。"

    empty.hidden = false


  }finally{

    if(version === renderVersion){

      loading.hidden = true

    }

  }

}


// ========================================
// 15. 搜尋與篩選事件
// ========================================

function applyFilters(){

  currentKeyword =
    $("shopSearch").value.trim()

  currentCategory =
    $("shopCategory").value

  currentAvailability =
    $("shopAvailability").value

  currentSort =
    $("shopSort").value


  currentPage = 1

  renderProducts()

}


function resetFilters(){

  $("shopSearch").value = ""

  $("shopCategory").value = "all"

  $("shopAvailability").value = "all"

  $("shopSort").value = "default"


  applyFilters()

}


function scrollToProducts(){

  document.querySelector(
    ".tb-shop-products"
  )?.scrollIntoView({

    behavior: "smooth",
    block: "start"

  })

}


function initEvents(){

  $("shopSearchBtn")
    .addEventListener("click", applyFilters)


  $("shopSearch")
    .addEventListener("keydown", event => {

      if(
        event.key === "Enter" &&
        !event.isComposing
      ){

        event.preventDefault()

        applyFilters()

      }

    })


  $("shopCategory")
    .addEventListener("change", applyFilters)


  $("shopAvailability")
    .addEventListener("change", applyFilters)


  $("shopSort")
    .addEventListener("change", applyFilters)


  $("shopResetBtn")
    .addEventListener("click", resetFilters)


  $("shopPrevPage")
    .addEventListener("click", () => {

      if(currentPage <= 1) return

      currentPage--

      renderProducts()

      scrollToProducts()

    })


  $("shopNextPage")
    .addEventListener("click", () => {

      const totalPages = Math.ceil(

        getFilteredProducts().length /
        PAGE_SIZE

      )

      if(currentPage >= totalPages) return

      currentPage++

      renderProducts()

      scrollToProducts()

    })

}


// ========================================
// 16. 初始化商城
// ========================================

async function init(){

  renderCart()


  try{

    $("shopLoading").hidden = false

    $("shopError").hidden = true

    $("shopContent").hidden = true


await loadShop()

if(isPreviewMode){

  $("cartIcon").hidden = true

  $("cartPanel").hidden = true

}

await loadShopProducts()

    await loadShopVariants()


    renderCategories()

    initEvents()


    $("shopLoading").hidden = true

    $("shopContent").hidden = false


    await renderProducts()


  }catch(error){

    console.error(
      "商城初始化失敗：",
      error
    )


    $("shopLoading").hidden = true

    $("shopContent").hidden = true

    $("shopError").hidden = false


    $("shopError").textContent =

      error instanceof Error

        ? error.message

        : "商城載入失敗，請稍後再試。"

  }

}


init()