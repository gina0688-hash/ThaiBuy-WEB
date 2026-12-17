
import { supabase } from "./supabase.js"

// ========================================
// ThaiBuy 智能上架
// 第一階段：批次管理、商品匯入、草稿儲存
// ========================================

const $ = id => document.getElementById(id)

const body = $("smartProductBody")
const main = document.querySelector(".smart-container")

const esc = v => String(v ?? "")
  .replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]))

const today = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei"
  }).format(new Date())

const uuid = () => crypto.randomUUID()

const num = v =>
  v === "" || v == null ? null : Number(v)

const fmt = v =>
  v == null
    ? "—"
    : Number(v).toLocaleString("zh-TW", {
        maximumFractionDigits: 4
      })

const localTime = v =>
  v
    ? new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Taipei",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
      }).format(new Date(v)).replace(" ", "T")
    : ""


// ========================================
// 共用販售及成本設定
// ========================================

const sales = [
  "publish_mode",
  "product_name",
  "series_id",
  "release_date",
  "preorder_type",
  "display_status",
  "preorder_deadline",
  "payment_method",
  "shipping_method",
  "second_payment_rule",
  "deposit_required",
  "deposit_amount",
  "description",
  "preorder_note"
]

const pricing = [
  "defaultStock",
  "sort_order",
  "shippingMode",
  "exchangeRate",
  "shippingRate",
  "volumetricDivisor",
  "profitMode",
  "profitValue",
  "roundingUnit",
  "salesTaxRate",
  "dutyRate",
  "importTaxRate",
  "transactionFeeRate",
  "paymentFeeRate",
  "thaiShipping",
"officialFee",
"taiwanShipping",
  "clearanceFee",
  "packagingCost",
  "otherCost"
]

const numericPricing = new Set(
  pricing.filter(x =>
    !["shippingMode", "profitMode"].includes(x)
  )
)

const defaults = Object.fromEntries(
  [...sales, ...pricing].map(k => [k, $(k).value])
)

defaults.release_date = today()


// ========================================
// 全域狀態
// ========================================

let batch = null
let batches = []
let series = []
let shops = []
let customs = []
let drafts = []
let variants = []
let images = []

const IMAGE_BUCKET = "smart-product-images"

const PUBLISH_IMAGE_BUCKET = "product-images"

const MAX_IMAGE_SIZE = 10 * 1024 * 1024

const IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
}

const imageUrlCache = new Map()

let imageBusy = false


let selected = new Set()

let tab = "draft"
let showCosts = false

let authorized = false
let busy = false
let dirty = false
let timer = null
let saving = null
let revision = 0

const changedDrafts = new Set()
const changedVariants = new Set()
const removedVariants = new Set()

let batchChanged = false

const editable = () =>
  authorized &&
  batch &&
  batch.status === "draft"

const canEdit = d =>
  editable() && d.status === "draft"

const canArchive = () =>
  authorized &&
  !!batch &&
  ["draft", "published"].includes(batch.status)

  const canCleanupImages = () =>
  authorized &&
  !!batch &&
  ["published", "archived"].includes(batch.status) &&
  images.some(i =>
    i.batch_id === batch.id &&
    i.status === "published" &&
    i.published_image_id &&
    i.published_image_url &&
    i.storage_path
  )

const status = s => {
  $("saveStatus").textContent = s
}


// ========================================
// 共用工具
// ========================================

function result(r){

  if(r.error){
    throw r.error
  }

  return r.data
}

function errorText(e){
  return e?.message || String(e)
}

function fail(e){

  console.error(e)

  status("操作失敗：" + errorText(e))

  alert(errorText(e))
}

function validNumber(
  v,
  min = 0,
  max = Infinity,
  integer = false
){

  return v === null || (
    Number.isFinite(v) &&
    v >= min &&
    v <= max &&
    (!integer || Number.isInteger(v))
  )
}

function checkNumber(el, v, integer = false){

  const min =
    el.min == null || el.min === ""
      ? 0
      : Number(el.min)

  const max =
    el.max == null || el.max === ""
      ? Infinity
      : Number(el.max)

  if(
    el.validity?.badInput ||
    !validNumber(v, min, max, integer)
  ){
    throw Error(
      "數值不正確：" +
      (el.id || el.dataset.field || "數量")
    )
  }

  return v
}


// ========================================
// 控制可操作項目
// ========================================

function setControls(){

  const edit = !!editable()

  for(const k of [...sales, ...pricing]){
    $(k).disabled = !edit
  }

  for(const k of [
"renameBatchBtn",
"deleteBatchBtn",
    "addSeriesBtn",
    "addProductBtn",
    "openImportBtn",
    "importJsonBtn",
    "deleteSelectedBtn",
    "saveDraftBtn"
  ]){
    $(k).disabled = !edit
  }

  $("archiveBatchBtn").disabled =
  !canArchive() || busy || imageBusy

  $("cleanupImagesBtn").hidden =
  !canCleanupImages()

$("cleanupImagesBtn").disabled =
  !canCleanupImages() || busy || imageBusy

  $("newBatchBtn").disabled = !authorized
  $("batchSelect").disabled = !authorized
  $("copyPromptBtn").disabled = !authorized

  // 尚未開放的功能

$("publishBtn").disabled =
  !edit || busy || imageBusy || !drafts.length

$("publishBtn").title =
  "驗證整批商品並確認正式上架"

  $("recalculateBtn").disabled = !edit
$("recalculateBtn").title = "重新計算所有草稿成本及售價"

$("openImagePoolBtn").disabled = !batch || !authorized
$("openImagePoolBtn").title = "管理整批商品圖片"

updateShopMode()

// 官方商城正式商品建立測試
if($("shop_id").value){

  $("publishBtn").disabled =
    !edit ||
    busy ||
    imageBusy ||
    !drafts.length ||
    !getCurrentShop()

  $("publishBtn").title =
    "建立官方商城商品（暫不公開販售）"

}

}


// ========================================
// 自動儲存
// ========================================

function mark({
  draft,
  variant,
  batchField = false
} = {}){

  if(draft){
    changedDrafts.add(draft)
  }

  if(variant){
    changedVariants.add(variant)
  }

  if(batchField){
    batchChanged = true
  }

  dirty = true
  revision++

  status("尚未儲存，將自動儲存…")

  clearTimeout(timer)

  timer = setTimeout(() => {

    save().catch(e => {

      console.error(e)

      status(
        "自動儲存失敗：" +
        errorText(e) +
        "；請按儲存草稿"
      )

    })

  }, 900)
}


// ========================================
// 整批設定資料
// ========================================

function batchPayload(){

  const p = {}

  for(const k of sales){
    p[k] = $(k).value
  }

p.series_id = p.series_id || null

p.shop_id = $("shop_id").value || null

if(p.shop_id){

  p.publish_mode = "individual"
  p.preorder_deadline = ""

}

p.release_date = p.release_date || null

  p.preorder_deadline =
    p.preorder_deadline
      ? new Date(
          p.preorder_deadline + ":00+08:00"
        ).toISOString()
      : null

  p.deposit_required =
    p.preorder_type === "limited" &&
    p.deposit_required === "true"

  p.deposit_amount =
    p.deposit_required
      ? checkNumber(
          $("deposit_amount"),
          num(p.deposit_amount) ?? 0,
          true
        )
      : 0

  p.pricing_settings = {
    ...(batch.pricing_settings || {})
  }

  for(const k of pricing){

    let v = $(k).value

    if(numericPricing.has(k)){

      v = checkNumber(
        $(k),
        num(v),
        [
          "defaultStock",
          "sort_order",
          "roundingUnit"
        ].includes(k)
      )

    }

    p.pricing_settings[k] = v
  }

  return p
}


// ========================================
// 草稿欄位
// ========================================

const draftKeys = [
  "id",
  "batch_id",
  "name",
  "name_en",
  "name_zh",
  "description",
  "category",
  "source_url",
  "source_product_id",

  // 官方商城資料
  "source_status",
  "source_preorder_end",
  "source_shipping_note",
  "source_tags",

  "price_thb",
  "weight_kg",
  "length_cm",
  "width_cm",
  "height_cm",
  "volumetric_weight_kg",
  "customs_category_id",
  "duty_rate",
  "commodity_tax_rate",
  "customs_snapshot",
  "source_data",
  "warnings",
  "final_price_twd",
  "pricing_overrides",
  "status",
  "sort_order"
]

draftKeys.push(
  "chargeable_weight_kg",
  "exchange_rate",
  "shipping_mode",
  "shipping_rate",
  "volumetric_divisor",
  "product_cost_twd",
  "shipping_cost_twd",
  "import_duty_twd",
  "import_tax_twd",
  "commodity_tax_twd",
  "clearance_fee_twd",
  "transaction_fee_twd",
  "thai_shipping_twd",
"official_fee_twd",
"taiwan_shipping_twd",
  "packaging_cost_twd",
  "other_cost_twd",
  "total_cost_twd",
  "target_profit_twd",
  "target_profit_rate",
  "suggested_price_twd",
  "sales_tax_twd",
  "payment_fee_rate",
"payment_fee_twd",
  "estimated_profit_twd"
)


const variantKeys = [
  "id",
  "draft_id",
  "group_name",
  "name",
  "price_thb",
  "price_twd",
  "stock",
  "is_active",
  "sort_order",

  // 官方規格資料
  "source_variant_id",
  "source_status"
]

const pick = (o, keys) =>
  Object.fromEntries(
    keys
      .filter(k => o[k] !== undefined)
      .map(k => [k, o[k]])
  )


// ========================================
// 儲存至 Supabase
// ========================================

async function save(){

  clearTimeout(timer)

  if(saving){

    await saving

    if(dirty){
      return save()
    }

    return
  }

  if(!dirty || !editable()){
    return
  }

  const rev = revision
  const id = batch.id

  const ds = [...changedDrafts]
  const vs = [...changedVariants]
  const rs = [...removedVariants]

  const bs = batchChanged

  const bp = bs ? batchPayload() : null

  const dp = drafts
    .filter(d =>
      ds.includes(d.id) && canEdit(d)
    )
    .map(d =>
      structuredClone(pick(d, draftKeys))
    )

  const vp = variants
    .filter(v =>
      vs.includes(v.id) &&
      drafts.some(d =>
        d.id === v.draft_id && canEdit(d)
      )
    )
    .map(v =>
      structuredClone(pick(v, variantKeys))
    )

  status("儲存中…")

  saving = (async () => {

    // 儲存整批共用設定

    if(bp){

      result(
        await supabase
          .from("smart_product_batches")
          .update(bp)
          .eq("id", id)
          .eq("status", "draft")
          .select("id")
          .single()
      )

    }

    // 先儲存商品草稿

    for(const row of dp){

      result(
        await supabase
          .from("smart_product_drafts")
          .upsert(row, {
            onConflict: "id"
          })
      )

    }

    // 再儲存規格

    for(const row of vp){

      result(
        await supabase
          .from("smart_product_variants")
          .upsert(row, {
            onConflict: "id"
          })
      )

    }

    // 刪除已移除的規格

    if(rs.length){

      result(
        await supabase
          .from("smart_product_variants")
          .delete()
          .in("id", rs)
      )

    }

    if(batch?.id === id && bp){
      Object.assign(batch, bp)
    }

    if(revision === rev){

      changedDrafts.clear()
      changedVariants.clear()
      removedVariants.clear()

      batchChanged = false
      dirty = false

      status(
        "草稿已儲存 " +
        new Date().toLocaleTimeString("zh-TW")
      )

    }

  })()

  try{

    await saving

  }finally{

    saving = null

  }

  if(dirty && revision !== rev){
    return save()
  }
}


// ========================================
// 避免重複操作
// ========================================

async function act(fn){

  if(busy || !authorized){
    return
  }

  busy = true
  main.inert = true

  try{

    await save()
    await fn()

  }catch(e){

    fail(e)

  }finally{

    busy = false
    main.inert = false

    setControls()
    updateMode()

  }
}


// ========================================
// 清除目前批次狀態
// ========================================

function clearState(){

  batch = null

  drafts = []
  variants = []
  images = []

  selected.clear()

  changedDrafts.clear()
  changedVariants.clear()
  removedVariants.clear()

  dirty = false
  batchChanged = false

  clearTimeout(timer)
}


// ========================================
// 批次管理
// ========================================

function renderBatchList(){

  $("batchSelect").innerHTML =
    '<option value="">請選擇商品批次</option>' +

    batches
      .filter(b => b.status === tab)
      .map(b => `
        <option value="${esc(b.id)}">
          ${esc(b.name)}
        </option>
      `)
      .join("")

  $("batchSelect").value = batch?.id || ""

  document
    .querySelectorAll(".batch-tabs .tab-btn")
    .forEach(b => {

      b.classList.toggle(
        "active",
        b.dataset.status === tab
      )

    })
}

async function loadBatches(){

  batches = result(
    await supabase
      .from("smart_product_batches")
      .select("*")
      .order("created_at", {
        ascending: false
      })
  )

  renderBatchList()
}


// ========================================
// 官方商城設定
// ========================================

async function loadShops(){

  shops = result(
    await supabase
      .from("shops")
      .select("*")
      .order("sort_order")
      .order("created_at")
  )

  renderShopOptions()
}


// ========================================
// 商城選單
// ========================================

function renderShopOptions(){

  const select = $("shop_id")

  const current = batch?.shop_id || ""

  select.replaceChildren(
    new Option("一般商品", "")
  )

  shops.forEach(shop => {

    select.add(
      new Option(
        shop.name +
        (shop.is_active ? "" : "（尚未公開）"),
        shop.id
      )
    )

  })

  if(current && !shops.some(s => s.id === current)){

    select.add(
      new Option("原商城（無法讀取）", current)
    )

  }

  select.value = current

  updateShopMode()
}


// ========================================
// 取得目前選擇的商城
// ========================================

function getCurrentShop(){

  return shops.find(
    s => s.id === $("shop_id").value
  ) || null

}


// ========================================
// 商城介面控制
// ========================================

function updateShopMode(){

  const isShop = !!$("shop_id").value
  const shop = getCurrentShop()
  const edit = !!editable()

  $("shopDefaultsWrap").hidden = !isShop
  $("shopDeadlineHint").hidden = !isShop

  // 避免已有商品的批次被轉移至其他商城
  $("shop_id").disabled =
    !edit || drafts.length > 0

  $("applyShopDefaultsBtn").disabled =
    !edit || !shop

  $("publish_mode").disabled =
    !edit || isShop

  $("preorder_deadline").disabled =
    !edit || isShop

  if(isShop){

    $("publish_mode").value = "individual"

    $("shopSettingHint").textContent =
      "官方商城商品固定獨立上架"

    $("shopDefaultsSummary").textContent =
      shop
        ? `提前結單 ${shop.preorder_buffer_days} 天・` +
          `預設庫存 ${shop.default_stock}`
        : "無法讀取商城設定"

  }else{

    $("shopSettingHint").textContent =
      "選擇官方商城可自動帶入商城設定"

    $("shopDefaultsSummary").textContent = ""

  }

}


// ========================================
// 套用商城預設設定
// ========================================

function applyShopDefaults(){

  if(!editable()) return

  const shop = getCurrentShop()

  if(!shop) return

  const settings = shop.default_settings || {}

  $("publish_mode").value = "individual"

  $("preorder_type").value =
    settings.preorder_type || "normal"

  $("display_status").value = "ongoing"

  $("preorder_deadline").value = ""

  $("defaultStock").value =
    shop.default_stock ?? 10

  $("payment_method").value =
    settings.payment_method ||
    "銀行轉帳／LINE PAY轉帳"

  $("shipping_method").value =
    settings.shipping_method ||
    "賣貨便／交貨便"

  $("second_payment_rule").value =
    settings.second_payment_rule || "none"

  $("deposit_required").value =
    String(
      $("preorder_type").value === "limited" &&
      settings.deposit_required === true
    )

  $("deposit_amount").value =
    $("deposit_required").value === "true"
      ? settings.deposit_amount ?? 0
      : 0

  $("description").value =
    settings.description || ""

  $("preorder_note").value =
    settings.preorder_note || ""

  updateMode()
  updateShopMode()

  mark({
    batchField: true
  })

  refreshPricing()

}

// ========================================
// 商品系列
// ========================================

async function loadSeries(){

  series = result(
    await supabase
      .from("product_series")
      .select("id,name,is_active")
      .eq("is_active", true)
      .order("sort_order")
      .order("created_at")
  )

  renderSeries()
}

function renderSeries(){

  const current =
    batch?.series_id ||
    $("series_id").value

  $("series_id").innerHTML =
    '<option value="">請選擇系列</option>' +

    series.map(s => `
      <option value="${esc(s.id)}">
        ${esc(s.name)}
      </option>
    `).join("")

  if(
    current &&
    !series.some(s => s.id === current)
  ){

    $("series_id").add(
      new Option(
        "原系列（已停用）",
        current
      )
    )

  }

  $("series_id").value = current || ""
}


// ========================================
// 報關品項
// ========================================

async function loadCustoms(){

  customs = result(
    await supabase
      .from("smart_customs_categories")
      .select("*")
      .eq("is_active", true)
      .order("sort_order")
      .order("name")
  )
}


// ========================================
// 載入批次共用設定
// ========================================

function fillBatch(){

  renderSeries()
  renderShopOptions()

  for(const k of sales){

    let v = batch?.[k] ?? defaults[k]

    if(batch && k === "series_id"){
      v = batch.series_id || ""
    }

    if(k === "preorder_deadline"){
      v = localTime(batch?.[k])
    }

    $(k).value = String(v ?? "")
  }

  for(const k of pricing){

    $(k).value = String(
      batch?.pricing_settings?.[k] ??
      defaults[k] ??
      ""
    )

  }

updateShopMode()
updateMode()
setControls()
render()

  status(
    batch
      ? "批次已載入"
      : "請先新增或選擇批次"
  )

  refreshPricing()
}


// ========================================
// 開啟批次
// ========================================

async function openBatch(id){

  if(!id){

    clearState()
    renderBatchList()
    fillBatch()

    return
  }

  const b = result(
    await supabase
      .from("smart_product_batches")
      .select("*")
      .eq("id", id)
      .single()
  )

  const ds = result(
    await supabase
      .from("smart_product_drafts")
      .select("*")
      .eq("batch_id", id)
      .order("sort_order")
      .order("created_at")
  )

  const im = result(
    await supabase
      .from("smart_product_images")
      .select("*")
      .eq("batch_id", id)
  )

  const vs = ds.length
    ? result(
        await supabase
          .from("smart_product_variants")
          .select("*")
          .in(
            "draft_id",
            ds.map(d => d.id)
          )
          .order("sort_order")
      )
    : []

  clearState()

  batch = b
  drafts = ds
  variants = vs
  images = im

  tab = b.status

  renderBatchList()
  fillBatch()
}


// ========================================
// 販售模式及集運模式
// ========================================

function updateMode(){

  const merged =
    $("publish_mode").value === "merged"

  $("mergedProductNameWrap").hidden =
    !merged

  const th =
    document.querySelector("th.sticky-name")

  if(th){

    th.textContent = merged
      ? "品名／款式"
      : "商品名稱"

  }

  const show =
    $("shippingMode").value === "tax_excluded"

    $("dutyRate").closest(".smart-field").hidden = !show

$("importTaxRate").closest(".smart-field").hidden = !show

  document
    .querySelectorAll(".customs-field")
    .forEach(x => {

      x.hidden = !show

    })

  $("deposit_required").disabled =
    !editable() ||
    $("preorder_type").value !== "limited"

  $("deposit_amount").disabled =
    !editable() ||
    $("preorder_type").value !== "limited" ||
    $("deposit_required").value !== "true"
}


// ========================================
// 表格輸入欄位
// ========================================

function field(d, k, {
  type = "text",
  cls = "",
  placeholder = "",
  step = "0.0001",
  min = 0,
  max = ""
} = {}){

  return `
    <input
      class="${cls}"
      data-field="${k}"
      type="${type}"
      value="${esc(d[k])}"
      placeholder="${placeholder}"

      ${
        type === "number"
          ? `
            min="${min}"
            step="${step}"
            ${max !== "" ? `max="${max}"` : ""}
          `
          : ""
      }

      ${canEdit(d) ? "" : "disabled"}
    >
  `
}


// ========================================
// 搜尋及篩選
// ========================================

function visibleDrafts(){

  const q = $("productSearch")
    .value
    .trim()
    .toLowerCase()

  const f = $("productFilter").value

  return drafts.filter(d =>

    (f === "all" || d.status === f) &&

    (
      !q ||

      [
        d.name,
        d.category,
        d.name_en,
        d.name_zh,

        ...variants
          .filter(v => v.draft_id === d.id)
          .map(v =>
            `${v.group_name || ""} ${v.name}`
          )

      ].join(" ").toLowerCase().includes(q)

    )

  )
}


// ========================================
// 渲染商品表格
// ========================================

function render(){

  const list = visibleDrafts()

  const disabled = d =>
    canEdit(d) ? "" : "disabled"

  body.innerHTML = list.map(d => {

    const vs = variants.filter(v =>
      v.draft_id === d.id &&
      v.is_active !== false
    )

    const count = vs.reduce(
      (s, v) => s + Number(v.stock || 0),
      0
    )

    const cats = customs.map(c => `

      <option
        value="${esc(c.id)}"
        ${c.id === d.customs_category_id
          ? "selected"
          : ""}
      >

        ${esc(c.name)}

        ${
c.duty_rate == null
  ? "（待確認）"
  : ` ${esc(c.duty_rate)}%${c.is_estimate ? "（預估）" : ""}`
        }

      </option>

    `).join("")

    const oldCat =
      d.customs_category_id &&
      !customs.some(
        c => c.id === d.customs_category_id
      )

      ? `
        <option
          selected
          value="${esc(d.customs_category_id)}"
        >
          原報關品項（停用）
        </option>
      `

      : ""

const calc = (k, cls = "") => `
  <td class="calculated-cell ${cls}"
      data-calc="${k}">
    ${formatCalculated(k, d[k])}
  </td>
`

    return `

      <tr data-id="${esc(d.id)}">

        <td class="sticky-check">

          <input
            type="checkbox"
            class="row-check"
            ${selected.has(d.id)
              ? "checked"
              : ""}
            ${disabled(d)}
          >

        </td>

<td class="sticky-image">

  ${renderImageButton(d)}

</td>

        <td class="sticky-name">
          ${field(d, "name", {
            cls: "name-input"
          })}
        </td>

        <td>
          ${field(d, "category", {
            cls: "category-input"
          })}
        </td>

        <td class="customs-field">

          <select
            class="customs-select"
            data-field="customs_category_id"
            ${disabled(d)}
          >

            <option value="">
              請選擇報關品項
            </option>

            ${cats}
            ${oldCat}

          </select>

        </td>

        <td class="customs-field">

          ${field(d, "duty_rate", {
            type: "number",
            cls: "customs-rate",
            max: 100,
            placeholder: "待確認"
          })}

        </td>

        <td>
          ${field(d, "price_thb", {
            type: "number"
          })}
        </td>

        <td>
          ${field(d, "weight_kg", {
            type: "number",
            placeholder: "實重"
          })}
        </td>

        <td>
          ${field(d, "length_cm", {
            type: "number",
            placeholder: "長"
          })}
        </td>

        <td>
          ${field(d, "width_cm", {
            type: "number",
            placeholder: "寬"
          })}
        </td>

        <td>
          ${field(d, "height_cm", {
            type: "number",
            placeholder: "高"
          })}
        </td>

        <td>
          ${field(d, "volumetric_weight_kg", {
            type: "number",
            placeholder: "材積重"
          })}
        </td>

        ${calc("chargeable_weight_kg")}

        ${calc("product_cost_twd", "cost-detail")}

        ${calc("shipping_cost_twd", "cost-detail")}

        ${calc("import_duty_twd", "cost-detail")}

        ${calc("import_tax_twd", "cost-detail")}

       <td class="calculated-cell cost-detail"
    data-calc="other_costs">
  ${fmt(getOtherCosts(d))}
</td>

        ${calc("total_cost_twd")}

        ${calc(
          "suggested_price_twd",
          "selling-price"
        )}

        <td>

          ${field(d, "final_price_twd", {
            type: "number",
            step: "1",
            placeholder: "售價"
          })}

        </td>

        ${calc("payment_fee_twd", "payment-fee-cell")}
        
        ${calc("sales_tax_twd", "sales-tax-cell")}

        ${calc("estimated_profit_twd")}

        <td>

          <button
            class="row-btn"
            data-action="variants"
            ${disabled(d)}
          >
            ${vs.length} 規格 / ${count}
          </button>

        </td>

        <td>

          <span class="status-${esc(d.status)}">

            ${
              ({
                draft: "待確認",
                ready: "可上架",
                published: "已上架",
                archived: "已封存"
              })[d.status] || "待確認"
            }

          </span>

        </td>

        <td>

          <button
            class="row-btn"
            data-action="details"
          >
            詳細
          </button>

        </td>

      </tr>

    `

  }).join("")

  document
    .querySelectorAll(".cost-detail")
    .forEach(x => {

      x.hidden = !showCosts

    })

updateMode()
stats()

refreshImageThumbnails()
  .catch(console.error)
}


// ========================================
// 商品統計
// ========================================

function stats(){

  $("totalProducts").textContent =
    drafts.length

  $("pendingProducts").textContent =
    drafts.filter(
      d => d.status === "draft"
    ).length

  $("readyProducts").textContent =
    drafts.filter(
      d => d.status === "ready"
    ).length

  $("publishedProducts").textContent =
    drafts.filter(
      d => d.status === "published"
    ).length

  $("missingImages").textContent =
    drafts.filter(d =>

      !images.some(i =>

        i.draft_id === d.id &&

        ["uploaded", "published"]
          .includes(i.status)

      )

    ).length

  const ids = visibleDrafts()
    .filter(canEdit)
    .map(d => d.id)

  const n = ids.filter(
    id => selected.has(id)
  ).length

  $("selectAll").checked =
    ids.length > 0 &&
    n === ids.length

  $("selectAll").indeterminate =
    n > 0 &&
    n < ids.length

  $("selectAll").disabled =
    !editable()

  $("selectedCount").textContent =
    `已選擇 ${selected.size} 項商品`
}


// ========================================
// 預設庫存及尺寸格式
// ========================================

function stockDefault(){

  return checkNumber(
    $("defaultStock"),
    num($("defaultStock").value) ?? 10,
    true
  )
}

const sizeName = s =>

  /^(XXS|XS|S|M|L|XL|XXL|2XL|3XL)$/i
    .test(s.trim())

    ? s.trim().toUpperCase() + " Size"

    : s.trim()


// ========================================
// 建立商品規格
// ========================================

function makeVariant(
  d,
  group,
  name,
  stock,
  price = null,
  thb = null
){

  return {
    id: uuid(),

    draft_id: d.id,

    group_name: group || null,

    name: name || "F",

    price_thb: thb,
    price_twd: price,

    stock,

    is_active: true,

    sort_order: 0
  }
}


// ========================================
// 官方商品狀態標準化
// ========================================

function normalizeSourceStatus(value){

  const v = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")

  const map = {

    in_stock: "in_stock",
    available: "in_stock",
    instock: "in_stock",

    pre_order: "preorder",
    preorder: "preorder",

    sold_out: "sold_out",
    soldout: "sold_out",
    out_of_stock: "sold_out",
    outofstock: "sold_out",

    unknown: "unknown"

  }

  return map[v] || "unknown"

}


// ========================================
// 官方結單日期格式驗證
// ========================================

function normalizeSourceDate(value){

  const v = String(value ?? "").trim()

  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)){
    return null
  }

  const date = new Date(v + "T00:00:00Z")

  if(!Number.isFinite(date.getTime())){
    return null
  }

  return date.toISOString().slice(0, 10) === v
    ? v
    : null

}


// ========================================
// 計算 ThaiBuy 商城結單日期
// ========================================

function calculateShopDeadline(sourceDate){

  const date = normalizeSourceDate(sourceDate)

  const shop = getCurrentShop()

  if(!date || !shop){

    return null

  }

  const days = Number(
    shop.preorder_buffer_days ?? 2
  )

  if(!Number.isInteger(days) || days < 0){

    return null

  }

  const deadline = new Date(
    date + "T00:00:00Z"
  )

  deadline.setUTCDate(
    deadline.getUTCDate() - days
  )

  return deadline.toISOString().slice(0, 10)

}

// ========================================
// 建立商品草稿
// ========================================

function makeDraft(p = {}){

  const en =
    String(p.name_en ?? "").trim()

  const zh =
    String(p.name_zh ?? "").trim()

  const name = String(

    p.name ??
    [en, zh].filter(Boolean).join(" ")

  ).trim() || "未命名商品"

  const price = num(p.price_thb)

  if(!validNumber(price)){
    throw Error("泰銖價格不正確：" + name)
  }

  const source = String(

    p.source_url ??
    p.product_url ??
    ""

  ).trim() || null

  const warnings = Array.isArray(p.warnings)
    ? p.warnings.map(String)
    : []

  if(price === null){
    warnings.push("缺少官方價格")
  }

  const d = {

    id: uuid(),

    batch_id: batch.id,

    name,
name_en: en || null,
name_zh: zh || null,

// 個別商品完整描述
description: String(p.description ?? "").trim(),

category: String(p.category ?? ""),

// 官方商城資料
source_status: $("shop_id").value
  ? normalizeSourceStatus(p.source_status)
  : null,

source_preorder_end:
  normalizeSourceDate(p.source_preorder_end),

source_shipping_note:
  String(p.source_shipping_note ?? "").trim() || null,

source_tags: Array.isArray(p.source_tags)
  ? [...new Set(
      p.source_tags
        .map(x => String(x).trim())
        .filter(Boolean)
    )]
  : [],

source_url: source,

    source_product_id:
      p.source_product_id
        ? String(p.source_product_id)
        : null,

    price_thb: price,

    source_data: structuredClone(p),

    warnings,

    status: "draft",

    sort_order: drafts.length + 1
  }

  const stock = stockDefault()

  let vs = []


  // 官方已有完整規格

  if(
    Array.isArray(p.variants) &&
    p.variants.length
  ){

    vs = p.variants.map(v => {

      if(typeof v === "string"){

        return makeVariant(
          d,
          null,
          sizeName(v),
          stock
        )

      }

      if(!v || typeof v !== "object"){
        throw Error("規格格式錯誤：" + name)
      }

      const qty = num(v.stock) ?? stock
      const pr = num(v.price_twd)
      const thb = num(v.price_thb)

      if(

        !validNumber(
          qty, 0, 2147483647, true
        ) ||

        !validNumber(
          pr, 0, Number.MAX_SAFE_INTEGER, true
        ) ||

        !validNumber(thb)

      ){

        throw Error(
          "規格價格或庫存不正確：" + name
        )

      }

const variant = makeVariant(

  d,

  String(
    v.group_name ?? v.color ?? ""
  ),

  sizeName(
    String(
      v.name ??
      v.size ??
      "F"
    )
  ),

  qty,
  pr,
  thb

)

if($("shop_id").value){

  variant.source_variant_id =
    v.source_variant_id != null
      ? String(v.source_variant_id).trim() || null
      : null

  variant.source_status =
    normalizeSourceStatus(v.source_status)

  // 官方商城使用 ThaiBuy 自訂的庫存上限
  variant.stock = stock

}

return variant

    })

  }else{

    // 依尺寸及顏色自動建立規格

    const sizes = Array.isArray(p.sizes)

      ? p.sizes
          .map(x => sizeName(String(x)))
          .filter(Boolean)

      : []

    const colors = Array.isArray(p.colors)

      ? p.colors
          .map(String)
          .filter(Boolean)

      : []

    const clothing =
      /服飾|衣服|上衣|襯衫|t-shirt|shirt|clothing|apparel/i
        .test(d.category)

const isShop = !!$("shop_id").value

const ss = sizes.length

  ? sizes

  : isShop

    ? p.single_variant === true
      ? ["F"]
      : []

    : clothing

      ? ["S Size", "M Size", "L Size"]

      : ["F"]


// 官方商城未取得規格資料
if(isShop && !ss.length){

  d.warnings.push(
    "未取得完整官方規格，請手動確認"
  )

}

    for(const c of colors.length ? colors : [null]){

      for(const s of ss){

        vs.push(
          makeVariant(
            d,
            c,
            s,
            stock
          )
        )

      }

    }

  }

vs.forEach((v, i) => {

  v.sort_order = i

  if($("shop_id").value){

    v.source_status =
      normalizeSourceStatus(v.source_status)

    // 單一規格商品沿用商品本身的官方貨態
    if(
      p.single_variant === true &&
      vs.length === 1 &&
      v.source_status === "unknown"
    ){

      v.source_status = d.source_status

    }

    v.source_variant_id =
      v.source_variant_id || null

    // 整款商品已售完
    if(d.source_status === "sold_out"){

      v.source_status = "sold_out"

    }

  }

})

if($("shop_id").value){

  if(d.source_status === "unknown"){

    d.warnings.push("官方商品貨態尚未確認")

  }

  if(
    d.source_status === "preorder" &&
    !d.source_preorder_end
  ){

    d.warnings.push("官方預購結單日期尚未確認")

  }

  if(!d.description){

    d.warnings.push("缺少個別商品描述")

  }

  if(!d.source_url){

    d.warnings.push("缺少官方商品網址")

  }

  if(vs.some(v => v.source_status === "unknown")){

    d.warnings.push("部分規格官方貨態尚未確認")

  }

}

return { d, vs }
}

function addMade({ d, vs }){

  drafts.push(d)

  variants.push(...vs)

  calculateDraft(d)

  mark({
    draft: d.id
  })

  vs.forEach(v => {

    mark({
      variant: v.id
    })

  })
}


// ========================================
// 共用彈出視窗
// ========================================

function modal(title, content, onSave){

  const dlg = document.createElement("dialog")

  dlg.style.cssText = `
    width:min(680px,94vw);
    max-height:85vh;
    overflow:auto;
    border:1px solid #e6d8ca;
    border-radius:14px;
    padding:20px;
    color:#3a1b1f;
  `

  dlg.innerHTML = `

    <h3>${esc(title)}</h3>

    ${content}

    <div style="
      display:flex;
      justify-content:flex-end;
      gap:8px;
      margin-top:16px;
    ">

      <button type="button" data-close>
        關閉
      </button>

      ${
        onSave

          ? `
            <button
              type="button"
              class="smart-btn primary"
              data-save
            >
              儲存
            </button>
          `

          : ""
      }

    </div>

  `

  document.body.append(dlg)

  dlg.querySelector("[data-close]").onclick =
    () => dlg.close()

  dlg.addEventListener("close", () => {

    dlg.remove()

  })

  if(onSave){

    dlg.querySelector("[data-save]").onclick =
      () => {

        try{

          onSave(dlg)

          dlg.close()

        }catch(e){

          alert(errorText(e))

        }

      }

  }

  dlg.showModal()

  return dlg
}


// ========================================
// 編輯規格及庫存
// ========================================

function editVariants(d){

  const existing = variants.filter(
    v => v.draft_id === d.id
  )

  const isShop = !!$("shop_id").value

const sourceStatusOptions = [
  ["unknown", "待確認"],
  ["in_stock", "有貨"],
  ["preorder", "預購中"],
  ["sold_out", "已售完"]
]

  const row = v => `

    <div
      class="vrow"
      data-id="${esc(v.id)}"
      style="
        display:grid;
      grid-template-columns:
  ${isShop
    ? "1fr 1fr 75px 65px 95px auto"
    : "1fr 1fr 90px 85px auto"};
        gap:6px;
        margin:6px 0;
      "
    >

      <input
        aria-label="款式"
        placeholder="款式"
        value="${esc(v.group_name)}"
      >

      <input
        aria-label="規格"
        placeholder="規格"
        value="${esc(v.name)}"
      >

      <input
        aria-label="售價"
        type="number"
        min="0"
        step="1"
        placeholder="售價"
        value="${esc(v.price_twd)}"
      >

      <input
        aria-label="庫存"
        type="number"
        min="0"
        step="1"
        value="${esc(v.stock)}"
      >

${isShop ? `

  <select data-source-status>

    ${sourceStatusOptions.map(([value, label]) => `

      <option
        value="${value}"
        ${normalizeSourceStatus(v.source_status) === value
          ? "selected"
          : ""}
      >
        ${label}
      </option>

    `).join("")}

  </select>

` : ""}

      <button
        type="button"
        data-remove
      >
        刪除
      </button>

    </div>

  `

  const dlg = modal(

    "規格／庫存：" + d.name,

    `
      <div style="font-size:12px">

        款式／規格／個別售價
        （空白沿用商品售價）／庫存

      </div>

      <div data-list>
        ${existing.map(row).join("")}
      </div>

      <button type="button" data-add>
        ＋ 新增規格
      </button>
    `,

    el => {

      const next = [
        ...el.querySelectorAll(".vrow")
      ].map((r, i) => {

        const [g, n, p, s] = [
          ...r.querySelectorAll("input")
        ].map(x => x.value)

        if(

          !n.trim() ||

          s === "" ||

          !validNumber(
            num(s),
            0,
            2147483647,
            true
          ) ||

          !validNumber(
            num(p),
            0,
            Number.MAX_SAFE_INTEGER,
            true
          )

        ){

          throw Error(
            "請確認規格名稱、售價及庫存"
          )

        }

        const old = existing.find(
          v => v.id === r.dataset.id
        )

        return {

          ...(
            old ||
            makeVariant(
              d,
              null,
              "單一規格",
              stockDefault()
            )
          ),

          id: r.dataset.id,

          group_name: g.trim() || null,

          name: sizeName(n),

          price_twd: num(p),

       stock: Number(s),

...(isShop ? {

  source_status: normalizeSourceStatus(
    r.querySelector("[data-source-status]")?.value
  )

} : {}),

sort_order: i
        }

      })

      if(!next.length){

        throw Error("至少保留一個規格")

      }

      const keys = next.map(v =>
        `${v.group_name || ""}\u0000${v.name}`
      )

      if(new Set(keys).size !== keys.length){

        throw Error("規格重複")

      }

      for(const v of existing){

        if(!next.some(n => n.id === v.id)){

          removedVariants.add(v.id)

          changedVariants.delete(v.id)

        }

      }

      variants = variants
        .filter(v => v.draft_id !== d.id)
        .concat(next)

      next.forEach(v => {

        mark({
          variant: v.id
        })

      })

      render()

    }

  )

  dlg.querySelector("[data-add]").onclick =
    () => {

      dlg.querySelector("[data-list]")
        .insertAdjacentHTML(

          "beforeend",

          row(
            makeVariant(
              d,
              null,
              "",
              stockDefault()
            )
          )

        )

    }

  dlg.addEventListener("click", e => {

    if(e.target.hasAttribute("data-remove")){

      e.target.closest(".vrow").remove()

    }

  })
}


// ========================================
// 商品詳細資料
// ========================================

function editDetails(d){

  const isShop = !!$("shop_id").value

  const disabled = canEdit(d) ? "" : "disabled"

  const sourceStatusOptions = [
    ["unknown", "待確認"],
    ["in_stock", "有貨"],
    ["preorder", "預購中"],
    ["sold_out", "已售完"]
  ]

const dlg = modal(

  "商品詳細：" + d.name,

    `

      ${isShop ? `

        <label>個別商品描述</label>

        <textarea
          id="detailDescription"
          style="min-height:180px"
          placeholder="商品尺寸、材質、內容物、贈品等"
          ${disabled}
        >${esc(d.description)}</textarea>

        <label>官方商品貨態</label>

        <select
          id="detailSourceStatus"
          ${disabled}
        >

          ${sourceStatusOptions.map(([value, label]) => `

            <option
              value="${value}"
              ${normalizeSourceStatus(d.source_status) === value
                ? "selected"
                : ""}
            >
              ${label}
            </option>

          `).join("")}

        </select>

        <label>官方預購結單日期</label>

        <input
          id="detailSourceDeadline"
          type="date"
          value="${esc(d.source_preorder_end)}"
          ${disabled}
        >

      <small>
  請填寫官方原始結單日期。
</small>

<label>ThaiBuy 預計結單日期（自動計算）</label>

<input
  id="detailShopDeadline"
  type="date"
  value="${esc(
    calculateShopDeadline(d.source_preorder_end)
  )}"
  readonly
  style="background:#f2ebe3"
>

<small>
  依商城設定提前
  ${getCurrentShop()?.preorder_buffer_days ?? 2}
  天結單，無官方日期則不自動設定。
</small>

        <label>官方預計出貨資訊</label>

        <textarea
          id="detailShippingNote"
          style="min-height:70px"
          placeholder="例如：預計2027年2月底開始出貨"
          ${disabled}
        >${esc(d.source_shipping_note)}</textarea>

        <label>搜尋標籤</label>

        <textarea
          id="detailTags"
          style="min-height:70px"
          placeholder="藝人、CP、系列名稱，以換行分隔"
          ${disabled}
        >${esc((d.source_tags || []).join("\n"))}</textarea>

        <hr>

      ` : `

        <p>
          商品描述及預購說明沿用整批設定。
        </p>

      `}

      <label>來源網址</label>

      <input
        id="detailSource"
        value="${esc(d.source_url)}"
        ${disabled}
      >

      <label>資料提醒</label>

      <textarea
        id="detailWarnings"
        ${disabled}
      >${esc((d.warnings || []).join("\n"))}</textarea>

      <p>
        來源圖片網址：
      </p>

      <pre style="
        white-space:pre-wrap;
        overflow-wrap:anywhere;
      ">${esc(
        JSON.stringify(
          d.source_data?.image_urls ??
          d.source_data?.images ??
          [],
          null,
          2
        )
      )}</pre>

    `,

    canEdit(d)

      ? el => {

        if(isShop){

          d.description =
            el.querySelector("#detailDescription")
              .value.trim()

          d.source_status =
            normalizeSourceStatus(
              el.querySelector("#detailSourceStatus").value
            )

          d.source_preorder_end =
            normalizeSourceDate(
              el.querySelector("#detailSourceDeadline").value
            )

          d.source_shipping_note =
            el.querySelector("#detailShippingNote")
              .value.trim() || null

          d.source_tags = [...new Set(

            el.querySelector("#detailTags")
              .value
              .split("\n")
              .map(x => x.trim())
              .filter(Boolean)

          )]

        }

        d.source_url =
          el.querySelector("#detailSource")
            .value
            .trim() || null

        d.warnings =
          el.querySelector("#detailWarnings")
            .value
            .split("\n")
            .map(x => x.trim())
            .filter(Boolean)

        mark({
          draft: d.id
        })

        render()

      }

      : null

  )

  if(isShop){

    const sourceDeadline =
      dlg.querySelector("#detailSourceDeadline")

    const shopDeadline =
      dlg.querySelector("#detailShopDeadline")

    sourceDeadline.addEventListener("input", () => {

      shopDeadline.value =
        calculateShopDeadline(
          sourceDeadline.value
        ) || ""

    })

  }

}


// ========================================
// 按鈕及事件綁定
// ========================================

function bind(){

    $("openImagePoolBtn").onclick = () => {

  openImageManager(null)
    .catch(fail)

}


  // ======================================
  // 新增批次
  // ======================================

  $("newBatchBtn").onclick = () =>

    act(async () => {

      const name = prompt("請輸入批次名稱")

      if(!name?.trim()){
        return
      }

      const b = result(
        await supabase
          .from("smart_product_batches")
          .insert({

            name: name.trim(),

            product_name: name.trim(),

            release_date: today()

          })
          .select("id")
          .single()
      )

      await loadBatches()

      await openBatch(b.id)

    })


  // ======================================
  // 切換批次
  // ======================================

  $("batchSelect").onchange = e => {

    const id = e.target.value

    act(async () => {

      await openBatch(id)

    }).finally(renderBatchList)

  }


  // ======================================
  // 批次狀態分類
  // ======================================

  document
    .querySelectorAll(".batch-tabs .tab-btn")
    .forEach(btn => {

      btn.onclick = () =>

        act(async () => {

          tab = btn.dataset.status

          await openBatch(null)

          renderBatchList()

        })

    })


  // ======================================
  // 修改批次名稱
  // ======================================

  $("renameBatchBtn").onclick = () =>

    act(async () => {

      if(!editable()){
        return
      }

      const n = prompt(
        "批次名稱",
        batch.name
      )

      if(!n?.trim()){
        return
      }

      result(
        await supabase
          .from("smart_product_batches")
          .update({
            name: n.trim()
          })
          .eq("id", batch.id)
          .eq("status", "draft")
          .select("id")
          .single()
      )

      batch.name = n.trim()

      await loadBatches()

    })


  // ======================================
  // 封存批次
  // ======================================

  
$("archiveBatchBtn").onclick = () =>

  act(async () => {

    if(!canArchive()){
      return
    }

    const batchId = batch.id

    const oldStatus = batch.status

    const message =
      oldStatus === "published"

        ? "確定封存已上架批次？\n\n" +
          "封存後僅供查閱。\n" +
          "不影響正式商品及前台販售。"

        : "確定封存草稿批次？\n\n" +
          "所有資料及圖片均會保留。"

    if(!confirm(message)){
      return
    }

    result(

      await supabase
        .from("smart_product_batches")
        .update({
          status: "archived"
        })
        .eq("id", batchId)
        .eq("status", oldStatus)
        .select("id")
        .single()

    )

    await loadBatches()

    tab = "archived"

    await openBatch(batchId)

    status("批次已封存，僅供查閱")

  })





    
// ======================================
// 刪除整個草稿批次
// ======================================

$("deleteBatchBtn").onclick = () =>

  act(async () => {

    if(!editable()){
      return
    }

    const batchId = batch.id
    const batchName = batch.name

    // 重新確認批次及商品狀態

    const current = result(

      await supabase
        .from("smart_product_batches")
        .select("id,status")
        .eq("id", batchId)
        .single()

    )

    if(current.status !== "draft"){
      throw Error("僅允許刪除草稿批次")
    }

    const currentDrafts = result(

      await supabase
        .from("smart_product_drafts")
        .select("id,status,published_product_id")
        .eq("batch_id", batchId)

    )

    if(currentDrafts.some(d =>
      d.status !== "draft" ||
      d.published_product_id
    )){
      throw Error("批次包含不可刪除的商品")
    }

    await reloadSmartImages()

    const targetImages = [...images]

    const sharedCount = targetImages.filter(i =>
      !i.draft_id
    ).length

    validateCleanupImages(targetImages)

    if(!confirm(

      `確定永久刪除整個批次？\n\n` +

      `批次名稱：${batchName}\n` +

      `商品草稿：${currentDrafts.length} 項\n` +

      `商品規格：${variants.length} 筆\n` +

      `暫存圖片：${targetImages.length} 張\n` +

      `其中系列共用圖片：${sharedCount} 張\n\n` +

      `此操作無法復原！`

    )){
      return
    }

    try{

      // 清除整批暫存圖片

      for(let i = 0; i < targetImages.length; i++){

        status(
          `清除圖片中 ${i + 1}/${targetImages.length}`
        )

        await deleteDraftImage(targetImages[i])

      }

      // 再次確認沒有剩餘圖片

      await reloadSmartImages()

      if(images.length){
        throw Error("仍有圖片尚未清除，停止刪除批次")
      }

      // 刪除批次
      // 草稿及規格由資料庫連帶刪除

      result(

        await supabase
          .from("smart_product_batches")
          .delete()
          .eq("id", batchId)
          .eq("status", "draft")
          .select("id")
          .single()

      )

    }catch(e){

      await openBatch(batchId)

      throw e

    }

    clearState()

    await loadBatches()

    fillBatch()

    status("批次及暫存資料已清除")

    alert("已成功刪除批次：" + batchName)

  })


// ======================================
// 清除已上架商品的暫存圖片
// ======================================

$("cleanupImagesBtn").onclick = () =>

  act(async () => {

    if(!canCleanupImages()){
      return
    }

    const batchId = batch.id

    await reloadSmartImages()

    const targets = images.filter(i =>

      i.batch_id === batchId &&
      i.status === "published" &&
      i.published_image_id &&
      i.published_image_url &&
      i.storage_path

    )

    if(!targets.length){

      alert("沒有需要清理的暫存圖片")

      return

    }

    if(!confirm(

      `確定清除 ${targets.length} 張暫存圖片？\n\n` +

      "正式商品圖片將保留。\n" +

      "商品成本、利潤及上架紀錄均不受影響。\n\n" +

      "清除後無法復原暫存圖片。"

    )){
      return
    }

    let success = 0

    const errors = []

    for(let n = 0; n < targets.length; n++){

      const img = targets[n]

      status(

        `清除暫存圖片中 ` +

        `${n + 1}/${targets.length}`

      )

      try{

        await cleanupPublishedDraftImage(img)

        success++

      }catch(e){

        errors.push(

          (img.image_label ||
           img.original_filename ||
           img.id) +

          "：" + errorText(e)

        )

      }

    }

    await openBatch(batchId)

    status(

      `暫存圖片已清除 ${success} 張，` +

      `未清除 ${errors.length} 張`

    )

    alert(

      `成功清除：${success} 張\n` +

      `未清除：${errors.length} 張\n\n` +

      (errors.length
        ? errors.join("\n")
        : "正式商品及歷史資料均已保留。")

    )

  })



  // ======================================
  // 新增商品系列
  // ======================================

  $("addSeriesBtn").onclick = () =>

    act(async () => {

      if(!editable()){
        return
      }

      const n = prompt(

        "新增商品系列",

        $("product_name").value ||
        batch.name

      )

      if(!n?.trim()){
        return
      }

      let s = series.find(
        x => x.name === n.trim()
      )

      if(!s){

        s = result(
          await supabase
            .from("product_series")
            .insert({
              name: n.trim()
            })
            .select("id,name")
            .single()
        )

      }

      await loadSeries()

      $("series_id").value = s.id

      if($("series_id").value !== s.id){

        throw Error(
          "新增系列未出現在有效系列清單"
        )

      }

      mark({
        batchField: true
      })

      await save()

    })


    // ======================================
// 官方商城選擇事件
// ======================================

$("shop_id").addEventListener("change", () => {

  if(!editable() || drafts.length > 0){
    renderShopOptions()
    return
  }

  if(getCurrentShop()){

    applyShopDefaults()

  }else{

    updateShopMode()
    updateMode()

    mark({
      batchField: true
    })

  }

  setControls()

})


// ======================================
// 手動重新套用商城預設設定
// ======================================

$("applyShopDefaultsBtn").onclick = () => {

  if(!editable() || !getCurrentShop()){
    return
  }

  if(!confirm(
    "確定重新套用商城預設販售設定？" +
    "\n目前手動修改的共用販售設定將被覆蓋。"
  )){
    return
  }

  applyShopDefaults()

  setControls()

}

  // ======================================
  // 共用設定自動儲存
  // ======================================

 for(const k of [...sales, ...pricing]){

  $(k).addEventListener("input", () => {

    if(!editable()){
      return
    }

    updateMode()

    mark({
      batchField: true
    })

    if(pricing.includes(k)){
      refreshPricing()
    }

  })

}


  // ======================================
  // JSON 匯入面板
  // ======================================

  $("openImportBtn").onclick = () => {

    $("importPanel").hidden =
      !$("importPanel").hidden

  }

  $("cancelImportBtn").onclick = () => {

    $("importPanel").hidden = true

  }



// ======================================
// 複製 ChatGPT 分析指令
// ======================================

$("copyPromptBtn").onclick = async () => {

  const shop = getCurrentShop()

  const isShop = !!$("shop_id").value

  const promptText = `
請分析我提供的官方商品網址或圖片，
並整理成可直接匯入 ThaiBuy 智能上架系統的商品資料。

【擷取條件】

商品模式：${isShop ? "官方商城" : "一般商品"}
商城名稱：${shop?.name || ""}
官方網站網址：${shop?.official_url || ""}
商品系列／搜尋關鍵字：
排除商品：
圖片命名前綴：${shop?.slug?.toUpperCase() || ""}

【官方網址分析規則】

1. 必須使用雲端瀏覽器實際開啟指定網站。
2. 等待商品及動態內容完整載入。
3. 自動判斷網站結構、商品分類及搜尋方式。
4. 依指定系列或關鍵字搜尋商品，包含大小寫及拼寫差異。
5. 若未指定關鍵字，擷取指定頁面及相關分頁內的商品。
6. 檢查所有相關分頁、載入更多按鈕及無限滾動內容。
7. 逐一進入商品詳情頁，確認價格、規格、商品描述及圖片。
8. 避免遺漏或重複擷取商品。
9. 已售完商品仍須擷取，並記錄官方貨態。
10. 不加入購物車、不下單、不付款。
11. 單次匯入最多200項商品，超過時分批輸出。
12. 遵守網站存取規則，不繞過登入或存取限制。

【圖片分析規則】

1. 辨識圖片中的商品名稱、價格及規格。
2. 多張圖片須交叉比對並排除重複商品。
3. 僅擷取可確認的商品資料。
4. 可從原始圖片裁切對應商品圖，不得生成替代圖片。

【JSON 輸出格式】

請輸出合法且可直接匯入的純 JSON：

${isShop ? `
{
  "products": [
    {
      "name": "完整英文品名 繁體中文品名",
      "name_en": "英文品名",
      "name_zh": "繁體中文品名",
      "category": "商品分類",
      "description": "完整繁體中文商品描述",
      "price_thb": null,
      "source_product_id": null,
      "source_status": "unknown",
      "source_preorder_end": null,
      "source_shipping_note": "",
      "source_tags": [],
      "single_variant": false,
      "sizes": [],
      "colors": [],
      "variants": [
        {
          "group_name": "",
          "name": "規格名稱",
          "price_thb": null,
          "source_variant_id": null,
          "source_status": "unknown"
        }
      ],
      "source_url": null,
      "image_urls": [],
      "image_key": "",
      "warnings": []
    }
  ]
}
` : `
{
  "products": [
    {
      "name": "完整英文品名 繁體中文品名",
      "name_en": "英文品名",
      "name_zh": "繁體中文品名",
      "category": "商品分類",
      "price_thb": null,
      "sizes": [],
      "colors": [],
      "source_url": null,
      "image_urls": [],
      "image_key": "",
      "warnings": []
    }
  ]
}
`}

【商品資料規則】

1. 保留完整官方英文品名、品牌及系列名稱。
2. 中文名稱使用自然且符合臺灣用語的繁體中文。
3. 英文品名在前，中文品名在後，合併至 name。
4. 官方價格使用泰銖純數字，不包含貨幣符號。
5. 缺少價格使用 null。
6. 規格以官方資料為準。
7. 缺少尺寸或顏色使用空陣列。
8. 不自行新增官方未提供的規格。
9. 價格不一致、規格缺漏及擷取不完整寫入 warnings。
10. 不猜測重量、材積、庫存或價格。
11. 無法確認的商品網址使用 null。
12. 不得捏造商品資料或圖片網址。
13. 列表與詳情頁價格不一致時，記錄差異。
14. 不得自行換算或設定臺幣售價。

${isShop ? `
【官方商城專用規則】

一、完整商品描述

description 必須整理官方提供的商品資訊，
使用繁體中文並適當換行。

包含以下官方有提供的內容：

- 商品介紹
- 商品尺寸
- 服飾尺寸表
- 材質
- 顏色及款式
- 商品內容物及數量
- 隨附贈品
- 使用方式
- 保存及清潔方式
- 官方注意事項
- 特殊購買限制

不得省略已取得的重要商品資訊。
不得自行編造官方未提供的內容。
商品尺寸不等於包裝尺寸，不得用於推算材積重。

二、官方商品貨態

source_status 僅允許以下四種值：

in_stock：官方有貨
preorder：官方預購中
sold_out：官方已售完或停止販售
unknown：無法確認

官方有貨不代表 ThaiBuy 有現貨。
不得將擷取失敗直接判定為售完。

三、官方預購日期

source_preorder_end 使用 YYYY-MM-DD 格式。
只填寫官方原始結單日期。
若官方使用泰國佛曆，須轉換為西元日期。
若官方有提供確切結單時間及時區，另記錄於 warnings。
無法確認日期時使用 null。
不得自行提前兩天或推測結單日期。
ThaiBuy 系統會自行計算提前結單日期。

四、官方出貨資訊

source_shipping_note 填寫官方預計出貨時間，
以繁體中文呈現。

必須區分官方出貨與臺灣到貨時間。
不得將官方出貨日期當成臺灣到貨日期。

五、商品及規格識別碼

source_product_id 使用可確認的官方商品識別碼。
source_variant_id 使用可確認的官方規格識別碼。
無法取得時使用 null，不得自行編造。

source_url 使用對應商品的官方詳情頁網址，
優先使用官方 canonical URL。

六、商品規格

有尺寸、顏色或款式選項的商品，
優先使用 variants 列出實際存在的各個規格。

每個規格包含：

group_name：顏色或款式，沒有則留空。
name：規格名稱。
price_thb：個別規格泰銖價格，無獨立價格則為 null。
source_variant_id：官方規格識別碼。
source_status：個別規格官方貨態。

不得自行交叉組合未確認存在的顏色與尺寸。
不得因為整款商品有貨，就判斷所有規格都有貨。

如果官方只有 M、L，
不得自行新增 S 或 XL。

只有確認商品沒有任何規格選項時，
才能設定 single_variant 為 true，
並將 variants、sizes、colors 設為空陣列。

無法確認規格時，
single_variant 設為 false，
variants、sizes、colors 設為空陣列，
並於 warnings 註明。

不得填寫 stock 或 price_twd。
ThaiBuy 系統會自行管理庫存及臺幣售價。

若不同規格有不同官方價格，
需逐一記錄並於 warnings 提醒人工確認售價。

七、搜尋標籤

source_tags 使用字串陣列。

可包含官方確認的：

- 藝人英文名稱
- 藝人中文名稱
- CP 名稱
- 戲劇名稱
- 商品系列
- 品牌名稱
- 官方商品分類

不得自行猜測藝人或 CP 關係。
避免重複標籤及不相關的搜尋詞。
` : `
【一般商品補充規則】

維持原有商品匯入格式。
尺寸及顏色依官方資料填寫。
若官方未提供尺寸則留空，
由 ThaiBuy 原有預設規格邏輯處理。

若不同規格價格不同，
請於 warnings 詳細註明。
`}

【圖片處理規則】

1. 每個商品必須提供唯一的 image_key。
2. 使用指定英文前綴及流水號。
3. 例如 GMMTV_001、GMMTV_002。
4. 不同批次或分批輸出不得重複使用配對碼。
5. 每個商品預設只下載一張官方主圖。
6. 優先取得清晰、完整且解析度較高的圖片。
7. 排除網站 Logo、廣告及無關圖片。
8. 圖片檔名必須與 image_key 完全一致，副檔名除外。
9. 圖片格式限 JPG、PNG、WEBP。
10. 單張圖片不得超過10MB。
11. 將可合法取得的商品圖片打包成 ZIP。
12. ZIP 解壓縮後不需重新命名。
13. 若圖片無法取得，寫入 warnings。
14. 不得以其他商品圖片或 AI 生成圖片替代。
15. 僅下載可取得且允許使用的商品圖片。

【完整度檢查】

輸出前再次確認：

- 是否已檢查所有相關商品分頁。
- 是否有遺漏或重複商品。
- 官方價格及規格是否正確。
- 官方商品及規格貨態是否正確。
- 商品描述是否完整。
- 官方結單日期是否正確。
- 圖片是否與商品正確對應。
- 圖片檔名是否與 image_key 一致。
- JSON 商品數量是否正確。
- JSON 格式是否合法。

【最終交付】

1. 完整純 JSON，獨立放在程式碼區塊內。
2. 可下載的商品圖片 ZIP。
3. 商品擷取總數。
4. 成功取得的圖片數量。
5. 未取得圖片的商品清單。
6. 價格差異及資料異常說明。
7. 商品擷取完整度及尚未確認的範圍。

若商品超過200項，請分批提供，
並保持所有圖片配對碼唯一。

若遇到網站登入、驗證、存取限制或技術問題，
請如實說明。

若無法使用雲端瀏覽器或產生圖片 ZIP，
請明確告知，不得宣稱已完成。

僅進行商品資料瀏覽、擷取及整理，不進行購買。

  `.trim()

  try{

    await navigator.clipboard.writeText(
      promptText
    )

    alert(
      isShop
        ? "已複製官方商城分析指令"
        : "已複製一般商品分析指令"
    )

  }catch{

    modal(

      "請手動複製分析指令",

      `
        <textarea
          readonly
          style="height:350px"
        >${esc(promptText)}</textarea>
      `,

      null

    )

  }

}


  // ======================================
  // JSON 批次匯入
  // ======================================

  $("importJsonBtn").onclick = () =>

    act(async () => {

      if(!editable()){
        return
      }

      const raw = $("jsonInput")
        .value
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")

      const parsed = JSON.parse(raw)

      const list = Array.isArray(parsed)

        ? parsed

        : parsed?.products

      if(
        !Array.isArray(list) ||
        !list.length
      ){

        throw Error(
          "JSON 必須是商品陣列或包含 products 陣列"
        )

      }

      if(list.length > 200){

        throw Error("單次最多 200 個品項")

      }

      const seen = new Set(

        drafts.map(d =>

          d.source_url ||
          d.name.trim().toLowerCase()

        )

      )

      let skipped = 0

      const made = []

      for(const p of list){

        if(
          !p ||
          typeof p !== "object" ||
          Array.isArray(p)
        ){

          throw Error("商品格式不正確")

        }

        if(

          !String(

            p.name ??

            [p.name_en, p.name_zh]
              .filter(Boolean)
              .join(" ")

          ).trim()

        ){

          throw Error("商品名稱不可空白")

        }

        const m = makeDraft(p)

        const key =
          m.d.source_url ||
          m.d.name.toLowerCase()

        if(seen.has(key)){

          skipped++

          continue

        }

        seen.add(key)

        m.d.sort_order =
          drafts.length +
          made.length +
          1

        made.push(m)

      }

      made.forEach(addMade)

      render()

      if(made.length){

        await save()

      }

      $("jsonInput").value = ""

      $("importPanel").hidden = true

      alert(
        `已匯入 ${made.length} 項；` +
        `略過疑似重複 ${skipped} 項`
      )

    })


  // ======================================
  // 手動新增商品
  // ======================================

  $("addProductBtn").onclick = () =>

    act(async () => {

      if(!editable()){
        return
      }

      const m = makeDraft({

        name: "未命名商品"

      })

      addMade(m)

      render()

      await save()

      main.inert = false

      body
        .querySelector(
          `tr[data-id="${m.d.id}"] .name-input`
        )
        ?.focus()

    })


// ======================================
// 確認批次上架
// ======================================

$("publishBtn").onclick = () => {

  const invalid = main.querySelector(
    "input:invalid, select:invalid, textarea:invalid"
  )

  if(invalid){

    invalid.reportValidity()

    return

  }

  act(async () => {

    await publishCurrentBatch()

  })

}


  // ======================================
  // 手動儲存草稿
  // ======================================

  $("saveDraftBtn").onclick = () =>

    act(async () => {

      status("草稿已儲存")

    })


  // ======================================
  // 刪除選取商品
  // ======================================

  
$("deleteSelectedBtn").onclick = () =>

  act(async () => {

    const targets = drafts.filter(d =>

      selected.has(d.id) &&
      canEdit(d)

    )

    const ids = targets.map(d => d.id)

    if(!ids.length){
      alert("請先勾選要刪除的商品")
      return
    }

    // 重新取得資料庫中的圖片

    await reloadSmartImages()

    const targetImages = images.filter(i =>
      ids.includes(i.draft_id)
    )

    const variantCount = variants.filter(v =>
      ids.includes(v.draft_id)
    ).length

    // 確認刪除範圍

    if(!confirm(
      `確定永久刪除以下資料？\n\n` +
      `商品草稿：${ids.length} 項\n` +
      `商品規格：${variantCount} 筆\n` +
      `暫存圖片：${targetImages.length} 張\n\n` +
      `刪除後無法復原。\n` +
      `不影響正式商品及其他未選取商品。`
    )){
      return
    }

    const batchId = batch.id

    try{

      // 檢查圖片是否皆可安全刪除

      validateCleanupImages(targetImages)

      // 先清除圖片

      for(let i = 0; i < targetImages.length; i++){

        status(
          `清除圖片中 ${i + 1}/${targetImages.length}`
        )

        await deleteDraftImage(targetImages[i])

      }

      // 再刪除商品草稿
      // 規格由資料庫連帶刪除

      const deleted = result(

        await supabase
          .from("smart_product_drafts")
          .delete()
          .eq("batch_id", batchId)
          .eq("status", "draft")
          .in("id", ids)
          .select("id")

      )

      // 重新載入批次

      await openBatch(batchId)

      if(deleted.length !== ids.length){

        throw Error(
          `預計刪除 ${ids.length} 項，` +
          `實際刪除 ${deleted.length} 項，請確認剩餘資料`
        )

      }

      status(
        `已刪除 ${deleted.length} 項草稿及 ` +
        `${targetImages.length} 張圖片`
      )

      alert("商品草稿及暫存圖片已清除")

    }catch(e){

      await openBatch(batchId)

      throw e

    }

  })


  // ======================================
  // 搜尋及商品篩選
  // ======================================

  $("productSearch").oninput = render

  $("productFilter").onchange = render


  // ======================================
  // 展開及收合成本明細
  // ======================================

  $("toggleDetailsBtn").onclick = () => {

    showCosts = !showCosts

    document
      .querySelectorAll(".cost-detail")
      .forEach(x => {

        x.hidden = !showCosts

      })

    $("toggleDetailsBtn").textContent =

      showCosts

        ? "收合成本明細"

        : "展開成本明細"

  }

// ======================================
// 整批重新計算
// ======================================

$("recalculateBtn").onclick = () => {

  refreshPricing()

  if(!dirty){
    status("成本已重新計算")
  }
}


// ======================================
// 離開材積重或售價欄位時更新顯示
// ======================================

body.addEventListener("focusout", e => {

  const el = e.target

  const key = el.dataset.field

  if(![
    "volumetric_weight_kg",
    "final_price_twd"
  ].includes(key)){
    return
  }

  const d = drafts.find(
    x => x.id === el.closest("tr")?.dataset.id
  )

  if(!d || !canEdit(d)){
    return
  }

  if(!el.validity.valid){
    return
  }

  el.value = d[key] ?? ""

})


  // ======================================
  // 全選商品
  // ======================================

  $("selectAll").onchange = e => {

    for(const d of visibleDrafts().filter(canEdit)){

      if(e.target.checked){

        selected.add(d.id)

      }else{

        selected.delete(d.id)

      }

    }

    render()

  }


  // ======================================
  // 商品欄位修改
  // ======================================

  body.addEventListener("input", e => {

    const el = e.target

    const k = el.dataset.field

    if(!k || el.tagName === "SELECT"){
      return
    }

    const d = drafts.find(
      x => x.id === el.closest("tr")?.dataset.id
    )

    if(!d || !canEdit(d)){
      return
    }

    try{

      let v = el.type === "number"

        ? checkNumber(
            el,
            num(el.value),
            k === "final_price_twd"
          )

        : el.value

      if(k === "name" && !v.trim()){

        el.setCustomValidity(
          "商品名稱不可空白"
        )

        return

      }

      el.setCustomValidity("")

      d[k] = v

d.pricing_overrides ||= {}

// 手動修改最終售價
if(k === "final_price_twd"){

  d.pricing_overrides.manual_price =
    v !== null
}

// 手動輸入材積重
if(k === "volumetric_weight_kg"){

  d.pricing_overrides.manual_volume =
    v
}


      if(k === "duty_rate"){

        d.customs_snapshot = {

          ...(d.customs_snapshot || {}),

          manual_override: true,

          duty_rate: v

        }

      }

refreshPricing(d)

mark({
  draft: d.id
})

}catch(err){

      el.setCustomValidity(
        errorText(err)
      )

      el.reportValidity()

    }

  })


  // ======================================
  // 商品勾選及報關品項變更
  // ======================================

  body.addEventListener("change", e => {

    const el = e.target

    const d = drafts.find(
      x => x.id === el.closest("tr")?.dataset.id
    )

    if(!d || !canEdit(d)){
      return
    }

    // 商品勾選

    if(el.classList.contains("row-check")){

      if(el.checked){

        selected.add(d.id)

      }else{

        selected.delete(d.id)

      }

      stats()

    }

    // 報關品項

    else if(
      el.dataset.field === "customs_category_id"
    ){

      const c = customs.find(
        x => x.id === el.value
      )

      d.customs_category_id =
        c?.id || null

      d.duty_rate =
        c?.duty_rate ?? null

      d.commodity_tax_rate =
        c?.commodity_tax_rate ?? null

      d.customs_snapshot = c

        ? {

          name: c.name,

          ccc_code: c.ccc_code,

          duty_rate: c.duty_rate,

          commodity_tax_rate:
            c.commodity_tax_rate,

          is_verified: c.is_verified,

          is_estimate: c.is_estimate,

          verified_at: c.verified_at,

          source_url: c.source_url

        }

        : {}

refreshPricing(d)

mark({
  draft: d.id
})

render()

    }

  })


  // ======================================
  // 規格及詳細資料按鈕
  // ======================================

  body.addEventListener("click", e => {

    const btn =
      e.target.closest("[data-action]")

    if(!btn){
      return
    }

    const d = drafts.find(
      x => x.id === btn.closest("tr")?.dataset.id
    )

    if(!d){
      return
    }

    if(

      btn.dataset.action === "variants" &&

      canEdit(d)

    ){

      editVariants(d)

    }

    if(btn.dataset.action === "details"){

      editDetails(d)

    }


    if(btn.dataset.action === "images"){

  openImageManager(d)
    .catch(fail)

}
  })


  // ======================================
  // 離開頁面前提醒
  // ======================================

  window.addEventListener("beforeunload", e => {

    if(dirty || saving || busy || imageBusy){

      e.preventDefault()

      e.returnValue = ""

    }

  })

}


// ========================================
// 初始化及管理員權限驗證
// ========================================

async function init(){

  setControls()

  $("batchSelect").innerHTML =
    '<option value="">請選擇商品批次</option>'

  body.innerHTML = ""

  status("檢查管理員權限…")

  try{

    const session = result(
      await supabase.auth.getSession()
    ).session

    if(!session){

      status(
        "尚未登入，請先登入管理員帳號後重新整理"
      )

      return

    }

    const ok = result(
      await supabase.rpc(
        "is_smart_product_admin"
      )
    )

    if(ok !== true){

      status("此帳號沒有智能上架權限")

      return

    }

    authorized = true

await Promise.all([

  loadBatches(),
  loadSeries(),
  loadCustoms(),
  loadShops()

])

    bind()

    fillBatch()

    status("請先新增或選擇批次")

  }catch(e){

    authorized = false

    setControls()

    fail(e)

  }

}


// ========================================
// 成本、稅金及售價計算
// ========================================

function round4(v){
  return v == null
    ? null
    : Math.round(v * 10000) / 10000
}

function getNumericSetting(id, fallback = null){

  const el = $(id)

  if(el.validity.badInput){
    return null
  }

  const v = num(el.value)

  if(v === null){
    return fallback
  }

  return Number.isFinite(v) && v >= 0
    ? v
    : null
}

function formatCalculated(key, value){

  if(value == null){
    return "—"
  }

  const isWeight =
    key.includes("weight")

  return Number(value).toLocaleString("zh-TW", {
    maximumFractionDigits: isWeight ? 4 : 2
  })
}

function getOtherCosts(d){

  if(d.total_cost_twd == null){
    return null
  }

  return round4(
      Number(d.thai_shipping_twd || 0) +
  Number(d.official_fee_twd || 0) +
  Number(d.taiwan_shipping_twd || 0) +
    Number(d.clearance_fee_twd || 0) +
    Number(d.transaction_fee_twd || 0) +
    Number(d.packaging_cost_twd || 0) +
    Number(d.other_cost_twd || 0) +
    Number(d.commodity_tax_twd || 0)
  )
}

function calculateDraft(d){

  const before = JSON.stringify(
    pick(d, draftKeys)
  )

  const warnings = []

  const settings =
    d.pricing_overrides ||= {}

  // 保留之前手動輸入的材積重
  if(!Object.hasOwn(settings, "manual_volume")){

    settings.manual_volume =
      d.volumetric_weight_kg ?? null
  }

  // 保留之前手動輸入的售價
  if(!Object.hasOwn(settings, "manual_price")){

    settings.manual_price =
      d.final_price_twd != null &&
      (
        d.suggested_price_twd == null ||
        d.final_price_twd !== d.suggested_price_twd
      )
  }

  // ======================================
  // 讀取整批成本設定
  // ======================================

  const rate =
    getNumericSetting("exchangeRate")

  const shippingRate =
    getNumericSetting("shippingRate")

  const divisor =
    getNumericSetting("volumetricDivisor")

  const mode =
    $("shippingMode").value

  const profitMode =
    $("profitMode").value

  const profitValue =
    getNumericSetting("profitValue")

  const salesTaxRate =
    getNumericSetting("salesTaxRate")

  const importTaxRate =
    getNumericSetting("importTaxRate")

  const transactionRate =
    getNumericSetting("transactionFeeRate", 0)

    const paymentFeeRate =
  getNumericSetting("paymentFeeRate", 1)

const validPaymentFee =
  paymentFeeRate != null &&
  paymentFeeRate >= 0 &&
  paymentFeeRate <= 100

d.payment_fee_rate =
  validPaymentFee ? paymentFeeRate : null

    const thaiShipping =
  getNumericSetting("thaiShipping", 0)

const officialFee =
  getNumericSetting("officialFee", 0)

const taiwanShipping =
  getNumericSetting("taiwanShipping", 0)

  const clearance =
    getNumericSetting("clearanceFee", 0)

  const packaging =
    getNumericSetting("packagingCost", 0)

  const other =
    getNumericSetting("otherCost", 0)

  const rounding =
    getNumericSetting("roundingUnit", 10)

  d.exchange_rate =
    rate > 0 ? rate : null

  d.shipping_rate = shippingRate

  d.shipping_mode = mode

  d.volumetric_divisor =
    divisor > 0 ? divisor : null

  // ======================================
  // 計算重量及材積
  // ======================================

  const weight = num(d.weight_kg)
  const length = num(d.length_cm)
  const width = num(d.width_cm)
  const height = num(d.height_cm)

  const manualVolume =
    num(settings.manual_volume)

  let volume = null

  const dimensions =
    [length, width, height]

  const completeDimensions =
    dimensions.every(v => v != null && v > 0)

  if(manualVolume != null && manualVolume > 0){

    volume = manualVolume

  }else if(completeDimensions && divisor > 0){

    volume =
      length * width * height / divisor

  }else if(dimensions.some(v => v != null)){

    warnings.push("長寬高或材積除數尚未填完整")
  }

  d.volumetric_weight_kg =
    round4(volume)

  const weights = [weight, volume]
    .filter(v =>
      v != null &&
      Number.isFinite(v) &&
      v > 0
    )

  const chargeable = weights.length
    ? Math.max(...weights)
    : null

  d.chargeable_weight_kg =
    round4(chargeable)

  // ======================================
  // 清除舊計算結果
  // 避免設定修改後保留錯誤金額
  // ======================================

  const clearFields = [
    "product_cost_twd",
    "shipping_cost_twd",
    "import_duty_twd",
    "import_tax_twd",
    "commodity_tax_twd",
    "clearance_fee_twd",
    "transaction_fee_twd",
    "thai_shipping_twd",
    "official_fee_twd",
    "taiwan_shipping_twd",
    "packaging_cost_twd",
    "other_cost_twd",
    "total_cost_twd",
    "target_profit_twd",
    "target_profit_rate",
    "suggested_price_twd",
    "sales_tax_twd",
    "payment_fee_twd",
    "estimated_profit_twd"
  ]

  clearFields.forEach(k => {
    d[k] = null
  })

  if(!settings.manual_price){
    d.final_price_twd = null
  }

  // ======================================
  // 基本資料確認
  // ======================================

  const priceTHB = num(d.price_thb)

  if(priceTHB == null || priceTHB < 0){
    warnings.push("尚未填寫官方價格")
  }

  if(!(rate > 0)){
    warnings.push("尚未設定有效匯率")
  }

  if(shippingRate == null){
    warnings.push("尚未設定國際運費")
  }

  if(chargeable == null){
    warnings.push("請填寫實重或材積重")
  }

  // ======================================
  // 商品成本及國際運費
  // ======================================

  const productCost =
    priceTHB != null &&
    priceTHB >= 0 &&
    rate > 0
      ? priceTHB * rate
      : null

  const shippingCost =
    chargeable != null &&
    shippingRate != null
      ? chargeable * shippingRate
      : null

  d.product_cost_twd =
    round4(productCost)

  d.shipping_cost_twd =
    round4(shippingCost)

    const thaiShippingCost =
  rate > 0 && thaiShipping != null
    ? thaiShipping * rate
    : null

const officialFeeCost =
  rate > 0 && officialFee != null
    ? officialFee * rate
    : null

const taiwanShippingCost =
  taiwanShipping

d.thai_shipping_twd =
  round4(thaiShippingCost)

d.official_fee_twd =
  round4(officialFeeCost)

d.taiwan_shipping_twd =
  round4(taiwanShippingCost)

  // ======================================
  // 進口稅費
  // ======================================

  let duty = 0
  let importTax = 0
  let commodityTax = 0

  let taxReady = true

  if(mode === "tax_excluded"){

    let dutyRate = num(d.duty_rate)

    // 沒有選擇個別報關品項時，
    // 才採用手動設定的共用稅率
    if(
      dutyRate == null &&
      !d.customs_category_id
    ){
      dutyRate =
        getNumericSetting("dutyRate")
    }

const unverifiedRate =
  d.customs_category_id &&
  d.customs_snapshot?.is_verified !== true &&
  d.customs_snapshot?.is_estimate !== true &&
  d.customs_snapshot?.manual_override !== true

    if(
      dutyRate == null ||
      dutyRate < 0 ||
      dutyRate > 100 ||
      unverifiedRate
    ){

      taxReady = false

      warnings.push("報關關稅率尚未確認")
    }

    if(
      importTaxRate == null ||
      importTaxRate > 100
    ){

      taxReady = false

      warnings.push("進口營業稅率不正確")
    }

if(
  productCost == null ||
  shippingCost == null ||
  thaiShippingCost == null ||
  officialFeeCost == null
){
  taxReady = false
}

    if(taxReady){

    const customsValue =
  productCost +
  shippingCost +
  thaiShippingCost +
  officialFeeCost

      const commodityRate =
        num(d.commodity_tax_rate) ?? 0

      duty =
        customsValue * dutyRate / 100

      commodityTax =
        (customsValue + duty) *
        commodityRate / 100

      importTax =
        (customsValue + duty + commodityTax) *
        importTaxRate / 100
    }

    settings.applied_duty_rate =
      taxReady ? dutyRate : null

  }else{

    // 包稅：不重複計算已包含的進口稅費

    settings.applied_duty_rate = 0

  }

  d.import_duty_twd =
    taxReady ? round4(duty) : null

  d.import_tax_twd =
    taxReady ? round4(importTax) : null

  d.commodity_tax_twd =
    taxReady ? round4(commodityTax) : null

  // ======================================
  // 其他成本
  // ======================================

  const transaction =
    productCost != null &&
    transactionRate != null
     ? (
    productCost +
    (thaiShippingCost ?? 0) +
    (officialFeeCost ?? 0)
  ) * transactionRate / 100
      : null

  d.transaction_fee_twd =
    round4(transaction)

  d.clearance_fee_twd =
    round4(clearance)

  d.packaging_cost_twd =
    round4(packaging)

  d.other_cost_twd =
    round4(other)

  const costReady =
    productCost != null &&
    shippingCost != null &&
    thaiShippingCost != null &&
    officialFeeCost != null &&
    taiwanShippingCost != null &&
    transaction != null &&
    clearance != null &&
    packaging != null &&
    other != null &&
    taxReady

  // ======================================
  // 計算總成本
  // ======================================

  if(costReady){

    const totalCost =
     productCost +
     shippingCost +
      thaiShippingCost +
     officialFeeCost +
      taiwanShippingCost +
      duty +
      importTax +
      commodityTax +
      transaction +
      clearance +
      packaging +
      other

    d.total_cost_twd =
      round4(totalCost)

    // ====================================
    // 計算目標利潤
    // ====================================

    if(profitValue != null){

      let targetProfit = profitValue

      if(profitMode === "percentage"){

        targetProfit =
          totalCost * profitValue / 100

        d.target_profit_rate =
          profitValue
      }

      d.target_profit_twd =
        round4(targetProfit)

      // ==================================
      // 計算建議含稅售價
      // ==================================

 if(
  salesTaxRate != null &&
  salesTaxRate <= 100 &&
  validPaymentFee &&
  rounding > 0
){

  const netRate =
    1 / (1 + salesTaxRate / 100) -
    paymentFeeRate / 100

  if(netRate > 0){

    const rawPrice =
      (totalCost + targetProfit) / netRate

    d.suggested_price_twd =
      Math.ceil(
        rawPrice / rounding - 1e-9
      ) * rounding

    // 未手動指定售價才自動帶入
    if(!settings.manual_price){

      d.final_price_twd =
        d.suggested_price_twd
    }

  }else{

    warnings.push("營業稅及金流費率設定不合理")

  }

}else{

  warnings.push("請確認營業稅、金流費率及進位設定")

}

    }else{

      warnings.push("尚未設定目標利潤")

    }
  }

// ======================================
// 國內營業稅、金流手續費及預估利潤
// ======================================

const finalPrice =
  num(d.final_price_twd)

if(finalPrice != null && finalPrice >= 0){

  // 第三方金流手續費
  if(validPaymentFee){

    d.payment_fee_twd =
      round4(
        finalPrice * paymentFeeRate / 100
      )

  }else{

    warnings.push("第三方金流費率不正確")

  }

  // 國內營業稅
  if(
    salesTaxRate != null &&
    salesTaxRate <= 100
  ){

    d.sales_tax_twd =
      round4(
        finalPrice *
        salesTaxRate /
        (100 + salesTaxRate)
      )

  }

  // 扣除所有成本及費用後的利潤
  if(
    d.total_cost_twd != null &&
    d.sales_tax_twd != null &&
    d.payment_fee_twd != null
  ){

    d.estimated_profit_twd =
      round4(
        finalPrice -
        d.sales_tax_twd -
        d.payment_fee_twd -
        d.total_cost_twd
      )

  }

}

settings.calculation_warnings =
  warnings

return before !== JSON.stringify(
  pick(d, draftKeys)
)
}


// ========================================
// 即時更新表格數字
// 不重新渲染整張表格
// ========================================

function updateCalculatedRow(d){

  const row = body.querySelector(
    `tr[data-id="${d.id}"]`
  )

  if(!row){
    return
  }

  row.querySelectorAll("[data-calc]")
    .forEach(el => {

      const key = el.dataset.calc

      const value =
        key === "other_costs"
          ? getOtherCosts(d)
          : d[key]

      el.textContent =
        formatCalculated(key, value)

      if(key === "estimated_profit_twd"){

        el.style.color =
          value == null
            ? ""
            : value < 0
              ? "#d94841"
              : "#327647"

        el.style.fontWeight = "700"
      }

      if(key === "total_cost_twd"){

        el.title = (
          d.pricing_overrides
            ?.calculation_warnings || []
        ).join("\n")
      }
    })

  // 自動更新材積重及最終售價
  // 避免覆蓋正在輸入的欄位

  for(const key of [
    "volumetric_weight_kg",
    "final_price_twd"
  ]){

    const el = row.querySelector(
      `[data-field="${key}"]`
    )

    if(el && document.activeElement !== el){

      el.value = d[key] ?? ""
    }
  }
}


// ========================================
// 單項或整批重新計算
// ========================================

function refreshPricing(target = null){

  const list = target
    ? [target]
    : drafts

  for(const d of list){

    if(!canEdit(d)){
      continue
    }

    const changed = calculateDraft(d)

    updateCalculatedRow(d)

    if(changed){

      mark({
        draft: d.id
      })
    }
  }
}



// ========================================
// 智能上架：圖片管理
// ========================================

function getBatchImages(){

  return images
    .filter(i =>
      i.batch_id === batch?.id &&
      ["uploaded", "published"].includes(i.status)
    )
    .sort((a,b) =>
      Number(a.sort_order ?? 0) -
      Number(b.sort_order ?? 0) ||
      String(a.id).localeCompare(String(b.id))
    )

}

function getDraftImages(draftId){

  return getBatchImages()
    .filter(i => i.draft_id === draftId)

}


// ========================================
// 圖片修改權限
// ========================================

function canEditImage(img){

  if(
    !editable() ||
    img.batch_id !== batch.id ||
    img.status !== "uploaded"
  ){
    return false
  }

  if(!img.draft_id){
    return true
  }

  const d = drafts.find(
    x => x.id === img.draft_id
  )

  return !!d && canEdit(d)

}


// ========================================
// 取得私人圖片預覽網址
// ========================================

async function getImageUrl(img){

  if(
    img.status === "published" &&
    img.published_image_url
  ){
    return img.published_image_url
  }

  if(!img.storage_path){
    return null
  }

  const path = img.storage_path

  const cached = imageUrlCache.get(path)

  if(
    cached &&
    cached.expires > Date.now()
  ){
    return cached.url
  }

  const data = result(

    await supabase.storage
      .from(IMAGE_BUCKET)
      .createSignedUrl(path, 3600)

  )

  imageUrlCache.set(path, {

    url: data.signedUrl,

    expires:
      Date.now() + 55 * 60 * 1000

  })

  return data.signedUrl

}


// ========================================
// 商品表格圖片按鈕
// ========================================

function renderImageButton(d){

  const list = getDraftImages(d.id)

  return `

    <button
      type="button"
      class="smart-image-btn"
      data-action="images"
      data-image-id="${esc(list[0]?.id)}"
      title="圖片管理（${list.length} 張）"
    >

      ${list.length ? "✓" : "＋"}

      ${
        list.length
          ? `
            <span class="smart-image-count">
              ${list.length}
            </span>
          `
          : ""
      }

    </button>

  `

}


// ========================================
// 更新商品縮圖
// ========================================

async function refreshImageThumbnails(){

  const buttons = [
    ...body.querySelectorAll(
      ".smart-image-btn[data-image-id]"
    )
  ]

  await Promise.allSettled(

    buttons.map(async btn => {

      const img = images.find(
        i => i.id === btn.dataset.imageId
      )

      if(!img){
        return
      }

      const url = await getImageUrl(img)

      if(!url || !btn.isConnected){
        return
      }

      btn.querySelector("img")?.remove()

      const preview =
        document.createElement("img")

      preview.src = url
      preview.alt = "商品圖片"
      preview.loading = "lazy"

      preview.onerror = () => {
        preview.remove()
      }

      btn.prepend(preview)

    })

  )

}


// ========================================
// 上傳單張圖片
// d 為 null：系列共用圖片
// ========================================

async function uploadDraftImage(d, file){

  if(
    !editable() ||
    (d && !canEdit(d))
  ){
    throw Error("目前不可修改圖片")
  }

  const ext = IMAGE_TYPES[file.type]

  if(!ext){
    throw Error("僅支援 JPG、PNG、WEBP")
  }

  if(file.size <= 0){
    throw Error("圖片內容為空")
  }

  if(file.size > MAX_IMAGE_SIZE){
    throw Error("圖片超過 10MB")
  }

  const id = uuid()

  const fileName = `${id}.${ext}`

  const path =
    `${batch.id}/${d?.id || "shared"}/${fileName}`

  const list = getBatchImages()

  const sortOrder = list.length

    ? Math.max(
        ...list.map(i =>
          Number(i.sort_order ?? 0)
        )
      ) + 1

    : 0


  // 上傳至私人 Storage

  result(

    await supabase.storage
      .from(IMAGE_BUCKET)
      .upload(path, file, {
        contentType: file.type,
        upsert: false
      })

  )


  // 建立圖片資料

  try{

    const row = result(

      await supabase
        .from("smart_product_images")
        .insert({

          id,

          batch_id: batch.id,

          draft_id: d?.id || null,

          original_filename: file.name,

          storage_path: path,

          file_name: fileName,

          image_label:
            d?.name ||
            file.name.replace(/\.[^.]+$/, ""),

          sort_order: sortOrder,

          status: "uploaded"

        })
        .select("*")
        .single()

    )

    images.push(row)

    return row

  }catch(e){

    const cleanup =
      await supabase.storage
        .from(IMAGE_BUCKET)
        .remove([path])

    if(cleanup.error){

      throw Error(
        errorText(e) +
        "；圖片清理失敗：" + path
      )

    }

    throw e

  }

}


// ========================================
// 刪除圖片
// ========================================


// ========================================
// 批次刪除前的圖片安全檢查
// ========================================

function validateCleanupImages(list){

  if(!editable()){
    throw Error("目前不可清除圖片")
  }

  for(const img of list){

    // 不允許清除正式上架的圖片

    if(
      img.status !== "uploaded" ||
      img.published_image_id ||
      img.published_image_url
    ){
      throw Error("包含不可清除的圖片")
    }

    if(!canEditImage(img)){
      throw Error("圖片不屬於目前可編輯的商品")
    }

    // 確認圖片路徑屬於目前草稿批次

    const expectedPrefix =
      `${batch.id}/${img.draft_id || "shared"}/`

    if(
      !img.storage_path ||
      !img.storage_path.startsWith(expectedPrefix)
    ){
      throw Error(
        "圖片儲存路徑異常，已停止刪除"
      )
    }

    // 避免誤刪被其他圖片紀錄使用的檔案

    if(images.some(i =>
      i.id !== img.id &&
      i.storage_path === img.storage_path
    )){
      throw Error(
        "圖片儲存路徑重複，已停止刪除"
      )
    }

  }

}


async function deleteDraftImage(img){

  if(!canEditImage(img)){
    throw Error("目前不可刪除圖片")
  }

  if(img.storage_path){

    result(

      await supabase.storage
        .from(IMAGE_BUCKET)
        .remove([img.storage_path])

    )

    imageUrlCache.delete(
      img.storage_path
    )

  }

  result(

    await supabase
      .from("smart_product_images")
      .delete()
      .eq("id", img.id)
      .eq("batch_id", batch.id)
      .eq("status", "uploaded")
      .select("id")
      .single()

  )

  images = images.filter(
    i => i.id !== img.id
  )

}


// ========================================
// 修改圖片標籤
// ========================================

async function saveImageLabel(img, label){

  if(!canEditImage(img)){
    throw Error("目前不可修改圖片")
  }

  const value = label.trim()

  result(

    await supabase
      .from("smart_product_images")
      .update({
        image_label: value
      })
      .eq("id", img.id)
      .eq("batch_id", batch.id)
      .eq("status", "uploaded")
      .select("id")
      .single()

  )

  img.image_label = value

}


// ========================================
// 重新載入圖片
// ========================================

async function reloadSmartImages(){

  images = result(

    await supabase
      .from("smart_product_images")
      .select("*")
      .eq("batch_id", batch.id)

  )

}


// ========================================
// 儲存整批圖片排序
// ========================================

async function saveImageOrder(list){

  if(!editable()){
    throw Error("目前不可修改圖片順序")
  }

  const changes = list
    .map((img,i) => ({
      img,
      order: i
    }))
    .filter(x =>
      x.img.sort_order !== x.order
    )

  if(changes.some(x => !canEditImage(x.img))){
    throw Error("排序包含不可修改的圖片")
  }

  try{

    for(const {img,order} of changes){

      result(

        await supabase
          .from("smart_product_images")
          .update({
            sort_order: order
          })
          .eq("id", img.id)
          .eq("batch_id", batch.id)
          .eq("status", "uploaded")
          .select("id")
          .single()

      )

      img.sort_order = order

    }

  }catch(e){

    await reloadSmartImages()

    throw e

  }

}


// ========================================
// 更新個別品項排序
// 保留其他品項在整批圖片中的位置
// ========================================

async function saveDraftImageOrder(d,list){

  const all = getBatchImages()

  let index = 0

  const next = all.map(img =>

    img.draft_id === d.id

      ? list[index++]

      : img

  )

  await saveImageOrder(next)

}


// ========================================
// 開啟圖片管理視窗
// ========================================

async function openImageManager(d = null){

  if(
    !batch ||
    !authorized ||
    busy ||
    imageBusy ||
    document.querySelector(".smart-image-dialog")
  ){
    return
  }

  const currentBatchId = batch.id

  imageBusy = true

  try{

    await save()

  }finally{

    imageBusy = false

  }

  if(
    batch?.id !== currentBatchId ||
    (d && !drafts.some(x => x.id === d.id))
  ){
    return
  }

  const pool = d === null

  const edit = pool
    ? !!editable()
    : !!canEdit(d)

  const getList = () =>

    pool

      ? getBatchImages()

      : getDraftImages(d.id)


  const dlg = document.createElement("dialog")

  dlg.className = "smart-image-dialog"

  dlg.innerHTML = `

    <h3>

      ${
        pool
          ? "圖片管理池｜" + esc(batch.name)
          : "圖片管理｜" + esc(d.name)
      }

    </h3>

    <div class="smart-image-hint">

      ${
        pool

          ? "整批商品圖片，第一張為合併商品主圖。"

          : "管理此品項圖片，可調整順序及圖片標籤。"
      }

    </div>

    ${edit ? `

      ${
        pool

          ? `

<div class="smart-image-auto-toolbar">

  <button
    type="button"
    class="smart-btn primary"
    data-auto-match
  >
    批次上傳並自動配對
  </button>

  <input
    type="file"
    data-auto-files
    accept="image/jpeg,image/png,image/webp"
    multiple
    hidden
  >

  <small>
    依圖片配對碼自動對應商品
  </small>

</div>

            <div class="smart-image-toolbar">

              <label>圖片歸屬：</label>

              <select data-owner>

                <option value="">
                  系列共用圖片
                </option>

                ${
                  drafts
                    .filter(canEdit)
                    .map(x => `

                      <option value="${esc(x.id)}">
                        ${esc(x.name)}
                      </option>

                    `).join("")
                }

              </select>

            </div>

          `

          : ""
      }

      <input
        type="file"
        data-file
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
      >

      <div class="smart-image-drop" data-drop>

        <strong>

          ${
            pool
              ? "＋ 新增圖片"
              : "＋ 新增品項圖片"
          }

        </strong>

        <small>
          點擊選擇或拖曳圖片｜
          JPG、PNG、WEBP｜
          單張最大 10MB
        </small>

      </div>

    ` : ""}

    <div
      class="smart-image-grid"
      data-grid
    ></div>

    <div class="smart-image-footer">

      <span
        class="smart-image-status"
        data-status
      ></span>

      <button
        type="button"
        class="smart-btn"
        data-close
      >
        關閉
      </button>

    </div>

  `

  document.body.append(dlg)

  const grid =
    dlg.querySelector("[data-grid]")

  const message =
    dlg.querySelector("[data-status]")

  const closeBtn =
    dlg.querySelector("[data-close]")

  const fileInput =
    dlg.querySelector("[data-file]")

  const drop =
    dlg.querySelector("[data-drop]")

  const ownerSelect =
    dlg.querySelector("[data-owner]")

    const autoMatchBtn =
  dlg.querySelector("[data-auto-match]")

const autoFiles =
  dlg.querySelector("[data-auto-files]")

if(pool && edit && autoMatchBtn && autoFiles){

  autoMatchBtn.onclick = () => {

    if(!imageBusy){

      autoFiles.click()

    }

  }

  autoFiles.onchange = async () => {

    const files = [...autoFiles.files]

    autoFiles.value = ""

    if(!files.length){
      return
    }

    await matchAndUploadImages(
      files,
      run,
      message
    )

  }

}


  // ======================================
  // 更新圖片顯示
  // ======================================

  async function refresh(){

    const list = getList()

    grid.innerHTML = list.length

      ? list.map((img,i) => {

        const owner = drafts.find(
          x => x.id === img.draft_id
        )

        const ownerName = img.draft_id

          ? owner?.name || "原商品"

          : "系列共用圖片"

        const imageEdit =
          edit && canEditImage(img)

        return `

          <div class="smart-image-card">

            <div
              class="smart-image-preview"
              data-preview="${esc(img.id)}"
            >
              載入圖片中…
            </div>

            <div class="smart-image-info">

              <div class="smart-image-label">

                ${
                  i === 0

                    ? pool
                      ? "★ 系列主圖"
                      : "★ 品項主圖"

                    : `圖片 ${i + 1}`
                }

              </div>

              <div class="smart-image-owner">

                ${esc(ownerName)}

              </div>

              <input
                class="smart-image-label-input"
                data-label="${esc(img.id)}"
                value="${esc(
                  img.image_label ??
                  owner?.name ??
                  img.original_filename ??
                  ""
                )}"
                placeholder="圖片標籤"
                ${imageEdit ? "" : "disabled"}
              >

              ${imageEdit ? `

                <div class="smart-image-actions">

                  <button
                    type="button"
                    data-op="label"
                    data-id="${esc(img.id)}"
                  >
                    儲存標籤
                  </button>

                  <button
                    type="button"
                    data-op="main"
                    data-id="${esc(img.id)}"
                    ${i === 0 ? "disabled" : ""}
                  >
                    設為主圖
                  </button>

                  <button
                    type="button"
                    data-op="left"
                    data-id="${esc(img.id)}"
                    ${i === 0 ? "disabled" : ""}
                  >
                    ←
                  </button>

                  <button
                    type="button"
                    data-op="right"
                    data-id="${esc(img.id)}"
                    ${
                      i === list.length - 1
                        ? "disabled"
                        : ""
                    }
                  >
                    →
                  </button>

                  <button
                    type="button"
                    class="delete-image"
                    data-op="delete"
                    data-id="${esc(img.id)}"
                  >
                    刪除
                  </button>

                </div>

              ` : ""}

            </div>

          </div>

        `

      }).join("")

      : `

        <div class="smart-image-empty">

          尚未上傳商品圖片

        </div>

      `


    message.textContent =
      `共 ${list.length} 張圖片`


    // 載入私人圖片

    await Promise.allSettled(

      list.map(async img => {

        const el = grid.querySelector(
          `[data-preview="${img.id}"]`
        )

        if(!el){
          return
        }

        try{

          const url = await getImageUrl(img)

          if(!url){
            throw Error("缺少圖片網址")
          }

          const preview =
            document.createElement("img")

          preview.src = url

          preview.alt =
            img.image_label || "商品圖片"

          preview.onerror = () => {

            el.textContent = "圖片載入失敗"

          }

          el.replaceChildren(preview)

        }catch{

          el.textContent = "圖片載入失敗"

        }

      })

    )

  }


  // ======================================
  // 避免操作期間遺失未儲存標籤
  // ======================================

  async function savePendingLabels(){

    for(const input of grid.querySelectorAll(
      "[data-label]"
    )){

      if(input.disabled){
        continue
      }

      const img = images.find(
        x => x.id === input.dataset.label
      )

      if(!img || !canEditImage(img)){
        continue
      }

      const owner = drafts.find(
        x => x.id === img.draft_id
      )

      const oldValue = String(
        img.image_label ??
        owner?.name ??
        img.original_filename ??
        ""
      ).trim()

      const value = input.value.trim()

      if(value !== oldValue){

        await saveImageLabel(img,value)

      }

    }

  }


  // ======================================
  // 防止重複操作
  // ======================================

  async function run(task){

if(imageBusy){
  return false
}

    imageBusy = true

    dlg.inert = true

    let error = null

    try{

      await savePendingLabels()

      await task()

    }catch(e){

      error = e

      console.error(e)

    }finally{

      try{

        if(!error){

          await refresh()

        }

        render()

      }catch(e){

        error ||= e

      }finally{

        imageBusy = false

        dlg.inert = false

      }

    }

if(error){

  message.textContent =
    "操作失敗：" + errorText(error)

  alert(errorText(error))

  return false

}

return true
  }


  // ======================================
  // 多張圖片上傳
  // ======================================

  async function uploadFiles(files){

    if(!edit || !files.length){
      return
    }

    const ownerId =
      pool ? ownerSelect?.value : d.id

    const target = pool

      ? ownerId
        ? drafts.find(x => x.id === ownerId)
        : null

      : d

    if(ownerId && !target){

      alert("找不到指定商品")

      return

    }

    await run(async () => {

      let success = 0

      const errors = []

      for(let i = 0; i < files.length; i++){

        const file = files[i]

        message.textContent =
          `上傳中 ${i + 1}/${files.length}`

        try{

          await uploadDraftImage(target,file)

          success++

        }catch(e){

          errors.push(
            file.name + "：" + errorText(e)
          )

        }

      }

      if(errors.length){

        await refresh()

        throw Error(

          `成功 ${success} 張，` +
          `失敗 ${errors.length} 張\n` +
          errors.join("\n")

        )

      }

    })

  }


  // ======================================
  // 檔案選擇及拖曳
  // ======================================

  if(edit && fileInput && drop){

    drop.onclick = () => {

      if(!imageBusy){

        fileInput.click()

      }

    }

    fileInput.onchange = async () => {

      const files = [
        ...fileInput.files
      ]

      fileInput.value = ""

      await uploadFiles(files)

    }

    drop.ondragover = e => {

      e.preventDefault()

      drop.classList.add("dragover")

    }

    drop.ondragleave = () => {

      drop.classList.remove("dragover")

    }

    drop.ondrop = async e => {

      e.preventDefault()

      drop.classList.remove("dragover")

      await uploadFiles([
        ...e.dataTransfer.files
      ])

    }

  }


  // ======================================
  // 標籤、主圖、排序及刪除
  // ======================================

  grid.onclick = async e => {

    const btn = e.target.closest("[data-op]")

    if(!btn || !edit || imageBusy){
      return
    }

    const list = getList()

    const index = list.findIndex(
      i => i.id === btn.dataset.id
    )

    if(index < 0){
      return
    }

    const img = list[index]

    if(!canEditImage(img)){
      return
    }

    const op = btn.dataset.op


    // 儲存圖片標籤

    if(op === "label"){

      const input = grid.querySelector(
        `[data-label="${img.id}"]`
      )

      if(!input){
        return
      }

      await run(async () => {

        await saveImageLabel(img,input.value)

      })

      return

    }


    // 刪除圖片

    if(op === "delete"){

      if(!confirm("確定刪除這張圖片？")){
        return
      }

      await run(async () => {

        await deleteDraftImage(img)

      })

      return

    }


    // 設為主圖

    if(op === "main"){

      list.splice(index,1)

      list.unshift(img)

    }


    // 向左移動

    else if(
      op === "left" &&
      index > 0
    ){

      [
        list[index - 1],
        list[index]
      ] = [
        list[index],
        list[index - 1]
      ]

    }


    // 向右移動

    else if(
      op === "right" &&
      index < list.length - 1
    ){

      [
        list[index + 1],
        list[index]
      ] = [
        list[index],
        list[index + 1]
      ]

    }else{

      return

    }


    // 儲存排序

    await run(async () => {

      if(pool){

        await saveImageOrder(list)

      }else{

        await saveDraftImageOrder(d,list)

      }

    })

  }


  // ======================================
  // 關閉圖片管理
  // ======================================

  async function closeManager(){

    if(imageBusy){
      return
    }

    imageBusy = true

    dlg.inert = true

    try{

      await savePendingLabels()

      dlg.close()

    }catch(e){

      alert(errorText(e))

    }finally{

      imageBusy = false

      dlg.inert = false

    }

  }

  closeBtn.onclick = closeManager

  dlg.addEventListener("cancel", e => {

    e.preventDefault()

    closeManager()

  })

  dlg.addEventListener("close", () => {

    dlg.remove()

    render()

  })


  dlg.showModal()

  await refresh()

}




// ========================================
// 批次圖片自動配對
// ========================================

function normalizeImageKey(value){

  return String(value ?? "")
    .trim()
    .normalize("NFC")
    .toUpperCase()

}


// ========================================
// 取得圖片檔名配對碼
// ========================================

function getFileImageKey(file){

  return normalizeImageKey(

    file.name.replace(/\.[^.]+$/, "")

  )

}


// ========================================
// 批次配對及上傳
// ========================================

async function matchAndUploadImages(
  files,
  run,
  message
){

  if(!editable() || imageBusy){
    return
  }

  const matched = []
  const skipped = []
  const unmatched = []

  const usedDrafts = new Set()


  // ======================================
  // 逐一配對圖片
  // ======================================

  for(const file of files){

    const key = getFileImageKey(file)


    // 檢查圖片格式

    if(
      !IMAGE_TYPES[file.type] ||
      file.size <= 0 ||
      file.size > MAX_IMAGE_SIZE
    ){

      unmatched.push({

        file,

        reason: "圖片格式或大小不符合規定"

      })

      continue

    }


    // 尋找 JSON 內相同的配對碼

    const targets = drafts.filter(d =>

      key &&

      normalizeImageKey(
        d.source_data?.image_key
      ) === key

    )


    // 找不到對應商品

    if(targets.length === 0){

      unmatched.push({

        file,

        reason: "找不到對應商品"

      })

      continue

    }


    // 避免配對碼重複

    if(targets.length > 1){

      unmatched.push({

        file,

        reason: "商品圖片配對碼重複"

      })

      continue

    }

    const d = targets[0]


    // 檢查商品是否可編輯

    if(!canEdit(d)){

      skipped.push({

        file,

        draft: d,

        reason: "商品不可修改"

      })

      continue

    }


    // 已有圖片則跳過

    if(getDraftImages(d.id).length){

      skipped.push({

        file,

        draft: d,

        reason: "商品已有圖片"

      })

      continue

    }


    // 同一次上傳避免重複配對

    if(usedDrafts.has(d.id)){

      unmatched.push({

        file,

        reason: "同一商品已有配對圖片"

      })

      continue

    }

    usedDrafts.add(d.id)

    matched.push({

      file,

      draft: d

    })

  }


  // ======================================
  // 依商品順序排列
  // ======================================

  matched.sort((a,b) =>

    Number(a.draft.sort_order ?? 0) -

    Number(b.draft.sort_order ?? 0)

  )


  // ======================================
  // 顯示配對結果
  // ======================================

  const summary = [

    `成功配對：${matched.length} 張`,

    `略過：${skipped.length} 張`,

    `無法配對：${unmatched.length} 張`

  ].join("｜")


  const detail = `

    <div class="smart-match-summary">

      ${esc(summary)}

    </div>

    <div class="smart-match-list">

      ${matched.map(x => `

        <div class="smart-match-row success">

          <strong>✓ ${esc(x.file.name)}</strong>

          <small>
            ${esc(x.draft.name)}
          </small>

        </div>

      `).join("")}

      ${skipped.map(x => `

        <div class="smart-match-row skipped">

          <strong>－ ${esc(x.file.name)}</strong>

          <small>

            ${esc(x.draft.name)}｜
            ${esc(x.reason)}

          </small>

        </div>

      `).join("")}

      ${unmatched.map(x => `

        <div class="smart-match-row failed">

          <strong>！${esc(x.file.name)}</strong>

          <small>
            ${esc(x.reason)}
          </small>

        </div>

      `).join("")}

    </div>

    <p class="smart-image-hint">

      僅上傳成功配對且尚未有圖片的商品。
      不會覆蓋原本的商品圖片。

    </p>

  `


  // ======================================
  // 等待管理員確認
  // ======================================

  const confirmed = await new Promise(resolve => {

    const dlg = modal(

      "批次圖片配對結果",

      detail,

      matched.length

        ? () => resolve(true)

        : null

    )

    const confirmBtn =
      dlg.querySelector("[data-save]")

    if(confirmBtn){

      confirmBtn.textContent =
        `確認上傳 ${matched.length} 張`

    }

    dlg.addEventListener(

      "close",

      () => resolve(false),

      { once: true }

    )

  })


  if(!confirmed || !matched.length){
    return
  }


  // ======================================
  // 正式上傳已配對圖片
  // ======================================

  let success = 0
let uploadSkipped = 0
const errors = []

const completed = await run(async () => {

    for(let i = 0; i < matched.length; i++){

      const {file,draft} = matched[i]

      message.textContent =

        `批次上傳中 ${i + 1}/${matched.length}`


      // 上傳前再次確認，避免重複上傳

      if(getDraftImages(draft.id).length){

        uploadSkipped++

        continue

      }

      try{

        await uploadDraftImage(draft,file)

        success++

      }catch(e){

        errors.push(

          draft.name + "：" + errorText(e)

        )

      }

    }

  })


// ======================================
// 顯示最終上傳結果
// ======================================

if(!completed){
  return
}

message.textContent =

    `成功上傳 ${success} 張｜` +

    `略過 ${skipped.length + uploadSkipped} 張｜` +

    `未配對 ${unmatched.length} 張｜` +

    `失敗 ${errors.length} 張`


  if(errors.length){

    alert(

      message.textContent +

      "\n\n" +

      errors.join("\n")

    )

  }else{

    alert(message.textContent)

  }

}


// ========================================
// 正式上架：資料驗證
// ========================================

async function validateCurrentBatch(batchId){

  if(!batch || batch.id !== batchId){
    throw Error("目前批次資料不一致")
  }

  const rpcName = batch.shop_id
    ? "smart_validate_shop_publish"
    : "smart_validate_publish"

  console.log("上架驗證 RPC：", rpcName)

  const validation = result(

    await supabase.rpc(
      rpcName,
      {
        p_batch_id: batchId
      }
    )

  )

  if(!validation || typeof validation.ok !== "boolean"){

    throw Error("無法取得上架驗證結果")

  }

  return validation

}

// ========================================
// 正式上架：確認視窗
// ========================================

function confirmPublish(validation){

  const errors = Array.isArray(validation.errors)
    ? validation.errors
    : []

  const warnings = Array.isArray(validation.warnings)
    ? [...validation.warnings]
    : []

  const merged =
    validation.publish_mode === "merged"

  // 加入官方商品資料提醒

  for(const d of drafts){

    for(const w of d.warnings || []){

      warnings.push(
        d.name + "：" + w
      )

    }

  }

  const targetImages = getBatchImages().filter(i =>

    i.status === "uploaded" &&
    (merged || i.draft_id)

  )

  const rows = drafts.map(d => {

    const vs = variants.filter(v =>

      v.draft_id === d.id &&
      v.is_active === true

    )

    return vs.map(v => `

      <tr>

        <td>${esc(d.name)}</td>

        <td>${esc(
          [v.group_name, v.name]
            .filter(Boolean)
            .join("／")
        )}</td>

        <td>
          NT$ ${fmt(
            v.price_twd ??
            d.final_price_twd
          )}
        </td>

        <td>${fmt(v.stock)}</td>

      </tr>

    `).join("")

  }).join("")


  const content = `

    <div class="smart-publish-summary">

      <div>

        <span>上架模式</span>

        <strong>
          ${merged
            ? "合併為單一商品"
            : "各品項獨立上架"}
        </strong>

      </div>

      <div>
        <span>正式商品</span>
        <strong>
          ${esc(validation.product_count)} 項
        </strong>
      </div>

      <div>
        <span>商品規格</span>
        <strong>
          ${esc(validation.variant_count)} 筆
        </strong>
      </div>

      <div>
        <span>正式圖片</span>
        <strong>
          ${targetImages.length} 張
        </strong>
      </div>

    </div>

    <div class="smart-publish-section">

      <h4>共用販售設定</h4>

      <div class="smart-publish-settings">

        <div>
          商品名稱：
          ${esc(
            merged
              ? batch.product_name
              : batch.name
          )}
        </div>

        <div>
          商品系列：
          ${esc(
            series.find(
              s => s.id === batch.series_id
            )?.name || "未選擇"
          )}
        </div>

        <div>
          上架日期：
          ${esc(batch.release_date)}
        </div>

        <div>
結單時間：
${esc(
  batch.shop_id
    ? "依各商品官方結單日期自動計算"
    : localTime(batch.preorder_deadline)
        .replace("T"," ") || "未設定"
)}
        </div>

        <div>
          付款方式：
          ${esc(batch.payment_method)}
        </div>

        <div>
          運送方式：
          ${esc(batch.shipping_method)}
        </div>

        <div>
          訂金：
          ${batch.deposit_required
            ? "NT$ " + fmt(batch.deposit_amount)
            : "不需要"}
        </div>

      </div>

    </div>

    ${
      errors.length
        ? `

          <div class="smart-publish-errors">

            <h4>以下問題需先修正</h4>

            ${errors.map(e => `
              <div>✕ ${esc(e)}</div>
            `).join("")}

          </div>

        `
        : `

          <div class="smart-publish-success">
            ✓ 上架資料驗證通過
          </div>

        `
    }

    ${
      warnings.length
        ? `

          <div class="smart-publish-warnings">

            <h4>上架前提醒</h4>

            ${warnings.map(w => `
              <div>・${esc(w)}</div>
            `).join("")}

          </div>

        `
        : ""
    }

    <div class="smart-publish-section">

      <h4>商品售價及庫存</h4>

      <div class="smart-publish-table-wrap">

        <table class="smart-publish-table">

          <thead>

            <tr>
              <th>商品名稱</th>
              <th>規格</th>
              <th>售價</th>
              <th>庫存</th>
            </tr>

          </thead>

          <tbody>

            ${rows}

          </tbody>

        </table>

      </div>

    </div>

    <div class="smart-publish-section">

      <h4>正式商品圖片</h4>

      <div class="smart-publish-images">

        ${targetImages.map(img => `

          <div class="smart-publish-image">

            <div
              data-publish-preview="${esc(img.id)}"
            >
              載入中…
            </div>

            <small>
              ${esc(img.image_label)}
            </small>

          </div>

        `).join("")}

      </div>

    </div>

    <p class="smart-image-hint">

      正式上架後，請至原本的商品管理頁面
      修改商品內容、售價、庫存及圖片。

    </p>

  `


  return new Promise(resolve => {

    const dlg = modal(

      "確認批次上架",

      content,

      validation.ok && !errors.length
        ? () => resolve(true)
        : null

    )

    dlg.classList.add(
      "smart-publish-dialog"
    )

    dlg.querySelector("[data-close]")
      .textContent = "取消"


    const confirmBtn =
      dlg.querySelector("[data-save]")

    if(confirmBtn){

confirmBtn.textContent =
  batch.shop_id
    ? "確認建立商品（暫不公開）"
    : "確認正式上架"

    }

    dlg.addEventListener(

      "close",

      () => resolve(false),

      { once: true }

    )


    // 載入圖片預覽

    Promise.allSettled(

      targetImages.map(async img => {

        const el = dlg.querySelector(

          `[data-publish-preview="${img.id}"]`

        )

        if(!el){
          return
        }

        try{

          const url =
            await getImageUrl(img)

          if(!url){
            throw Error("缺少圖片網址")
          }

          const preview =
            document.createElement("img")

          preview.src = url

          preview.alt =
            img.image_label || "商品圖片"

          preview.onerror = () => {

            el.textContent =
              "圖片載入失敗"

          }

          el.replaceChildren(preview)

        }catch{

          el.textContent =
            "圖片載入失敗"

        }

      })

    )

  })

}


// ========================================
// 正式上架：取得公開圖片網址前綴
// ========================================

function getPublishBaseUrl(){

  const marker = "__SMART_IMAGE__"

  const {data} = supabase.storage

    .from(PUBLISH_IMAGE_BUCKET)

    .getPublicUrl(marker)

  const url = data?.publicUrl

  if(!url || !url.endsWith(marker)){

    throw Error("無法取得正式圖片網址")

  }

  return url.slice(0, -marker.length)

}


// ========================================
// 正式上架：複製單張圖片
// ========================================

async function copyPublishImage(
  img,
  batchId,
  attemptId
){

  if(
    img.batch_id !== batchId ||
    img.status !== "uploaded" ||
    img.published_image_id
  ){

    throw Error("圖片狀態不正確")

  }

  const prefix =
    `${batchId}/${img.draft_id || "shared"}/`

  if(
    !img.storage_path ||
    !img.storage_path.startsWith(prefix)
  ){

    throw Error("暫存圖片路徑不正確")

  }

  // 從私人暫存區下載圖片

  const file = result(

    await supabase.storage

      .from(IMAGE_BUCKET)

      .download(img.storage_path)

  )

  if(!file || file.size <= 0){

    throw Error("無法取得圖片內容")

  }

  const ext = IMAGE_TYPES[file.type]

  if(!ext){

    throw Error(
      "正式圖片格式不支援：" + file.type
    )

  }

  if(file.size > MAX_IMAGE_SIZE){

    throw Error("圖片超過大小限制")

  }

  // 每次上架使用獨立路徑
  // 避免與其他上架操作互相覆蓋

  const path =

    `products/smart/${batchId}/` +

    `${attemptId}/${img.id}.${ext}`


  result(

    await supabase.storage

      .from(PUBLISH_IMAGE_BUCKET)

      .upload(path, file, {

        contentType: file.type,

        upsert: false

      })

  )

  return path

}


// ========================================
// 正式上架：清理未使用的正式圖片
// ========================================

async function cleanupPublishImages(
  paths,
  baseUrl
){

  const errors = []

  for(const path of paths){

    try{

      // 再次確認圖片未被正式商品使用

      const used = result(

        await supabase

          .from("product_images")

          .select("id")

          .eq(
            "image_url",
            baseUrl + path
          )

          .limit(1)

      )

      // 已被正式商品使用，不得刪除

      if(used.length){

        continue

      }

      result(

        await supabase.storage

          .from(PUBLISH_IMAGE_BUCKET)

          .remove([path])

      )

    }catch(e){

      errors.push(

        path + "：" + errorText(e)

      )

    }

  }

  return errors

}


// ========================================
// 正式上架：主流程
// ========================================

async function publishCurrentBatch(){

  if(!editable() || imageBusy){

    throw Error("目前不可上架")

  }

  const batchId = batch.id

  const attemptId = uuid()

  const imageMap = {}

  const copiedPaths = []

  let baseUrl = ""

  let rpcStarted = false

  let publishResult = null


  // ======================================
  // 1. 儲存及重新載入商品資料
  // ======================================

  await save()

  await openBatch(batchId)

  await save()

  status("正在驗證上架資料…")


  // ======================================
  // 2. 執行上架驗證
  // ======================================

  const validation =
    await validateCurrentBatch(batchId)


  // ======================================
  // 3. 顯示確認視窗
  // ======================================

  const confirmed =
    await confirmPublish(validation)

  if(!confirmed || !validation.ok){

    status("尚未執行正式上架")

    return

  }


  // ======================================
  // 4. 確認並取得應上架圖片
  // ======================================

  const merged =
    batch.publish_mode === "merged"

  const targetImages =
    getBatchImages().filter(i =>

      i.status === "uploaded" &&

      (merged || i.draft_id)

    )

  baseUrl = getPublishBaseUrl()


  try{

    // ====================================
    // 5. 複製正式圖片
    // ====================================

    for(let n = 0; n < targetImages.length; n++){

      const img = targetImages[n]

      status(

        `正式圖片複製中 ` +

        `${n + 1}/${targetImages.length}`

      )

      const path = await copyPublishImage(

        img,

        batchId,

        attemptId

      )

      copiedPaths.push(path)

      imageMap[img.id] = path

    }


    // ====================================
    // 6. 執行正式上架 RPC
    // ====================================

    status("正在建立正式商品及規格…")

    rpcStarted = true

const rpcName = batch.shop_id
  ? "smart_publish_shop_batch"
  : "smart_publish_batch"

console.log("正式上架 RPC：", rpcName)

publishResult = result(

  await supabase.rpc(

    rpcName,

        {

          p_batch_id: batchId,

          p_images: imageMap,

          p_public_base_url: baseUrl

        }

      )

    )

    if(publishResult?.ok !== true){

      throw Error("未取得正式上架成功結果")

    }


  }catch(e){

    // ====================================
    // 7. 上架失敗處理
    // ====================================

    console.error(e)

    // 如果已送出正式上架 RPC，
    // 網路斷線時無法保證交易是否已完成。
    // 此時保留正式圖片，避免誤刪。

    if(rpcStarted){

      let latest = null

      try{

        latest = result(

          await supabase

            .from("smart_product_batches")

            .select("id,status")

            .eq("id", batchId)

            .single()

        )

      }catch(checkError){

        console.error(checkError)

      }

      if(latest?.status === "published"){

        tab = "published"

        await loadBatches()

        await openBatch(batchId)

        alert(

          "資料庫顯示批次已上架，" +

          "但本次未收到完整成功回應。" +

          "\n請至商品管理確認結果，" +

          "不要重複上架。"

        )

        return

      }

      throw Error(

        errorText(e) +

        "\n正式上架請求已送出，" +

        "本次複製的圖片暫時保留。" +

        "\n請先確認資料庫狀態，" +

        "不要立即重複上架。"

      )

    }


    // 尚未送出 RPC，
    // 可清理本次已成功複製的圖片

    status("正在清理未使用的正式圖片…")

    const cleanupErrors =
      await cleanupPublishImages(

        copiedPaths,

        baseUrl

      )

    if(cleanupErrors.length){

      throw Error(

        errorText(e) +

        "\n部分正式圖片清理失敗：\n" +

        cleanupErrors.join("\n")

      )

    }

    throw Error(

      errorText(e) +

      "\n本次已複製的圖片已清理，" +

      "原始暫存圖片保留。"

    )

  }


  // ======================================
  // 8. 正式上架成功
  // ======================================

  try{

    tab = "published"

    await loadBatches()

    await openBatch(batchId)

    status("正式上架完成")

  }catch(e){

    console.error(e)

    alert(

      "正式商品已成功建立，" +

      "但後台重新載入失敗。" +

      "\n請重新整理頁面確認，" +

      "不要再次上架。"

    )

    return

  }


  alert(

    "正式上架成功！\n\n" +

    `正式商品：${publishResult.product_count} 項\n` +

    `商品規格：${publishResult.variant_count} 筆\n` +

    `商品圖片：${publishResult.image_count} 張\n\n` +

    "請至原本的商品管理頁面確認商品。"

  )

}



// ========================================
// 安全清除已上架的私人暫存圖片
// ========================================

async function cleanupPublishedDraftImage(img){

  if(

    !authorized ||
    !batch ||

    !["published", "archived"]
      .includes(batch.status) ||

    img.batch_id !== batch.id ||

    img.status !== "published" ||

    !img.published_image_id ||

    !img.published_image_url ||

    !img.storage_path

  ){

    throw Error("圖片不符合清理條件")

  }


  // 確認暫存圖片路徑

  const prefix =

    `${batch.id}/${img.draft_id || "shared"}/`

  if(!img.storage_path.startsWith(prefix)){

    throw Error("暫存圖片路徑異常")

  }


  // 避免刪除其他圖片共用的檔案

  if(images.some(i =>

    i.id !== img.id &&

    i.storage_path === img.storage_path

  )){

    throw Error("暫存圖片路徑重複")

  }


  // 確認正式商品圖片紀錄仍存在

  const official = result(

    await supabase

      .from("product_images")

      .select("id,product_id,image_url")

      .eq("id", img.published_image_id)

      .maybeSingle()

  )

  if(

    !official ||

    official.image_url !== img.published_image_url

  ){

    throw Error(

      "正式圖片已修改或不存在，保留暫存圖片"

    )

  }


  // 確認正式圖片屬於此批次的正式商品

  const owners = drafts.filter(d =>

    !img.draft_id || d.id === img.draft_id

  )

  if(!owners.some(d =>

    d.published_product_id === official.product_id

  )){

    throw Error("正式商品對應關係異常")

  }


  // 取得正式圖片的 Storage 路徑

  const baseUrl = getPublishBaseUrl()

  const expectedPrefix =

    baseUrl + `products/smart/${batch.id}/`

  if(!official.image_url.startsWith(expectedPrefix)){

    throw Error("正式圖片網址異常")

  }

  const publicPath =

    official.image_url.slice(baseUrl.length)


  // 確認正式圖片檔案確實可以取得

  const publicFile = result(

    await supabase.storage

      .from(PUBLISH_IMAGE_BUCKET)

      .download(publicPath)

  )

  if(!publicFile || publicFile.size <= 0){

    throw Error("正式圖片檔案不存在或內容為空")

  }


  // 安全清除私人暫存圖片
  // 不操作正式圖片空間

  result(

    await supabase.storage

      .from(IMAGE_BUCKET)

      .remove([img.storage_path])

  )

  imageUrlCache.delete(img.storage_path)


  // 保留圖片紀錄及正式圖片網址
  // 僅清除暫存檔案路徑

  result(

    await supabase

      .from("smart_product_images")

      .update({

        storage_path: null

      })

      .eq("id", img.id)

      .eq("batch_id", batch.id)

      .eq("status", "published")

      .eq("storage_path", img.storage_path)

      .select("id")

      .single()

  )

  img.storage_path = null

}


// ========================================
// 系統初始化
// ========================================

init()
