import { supabase } from "./supabase.js"
import { loadAuth, bindLogout } from "./auth.js"

const user = await loadAuth()

if(!user) throw new Error("未登入")

bindLogout()

function pvEscape(value){return String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')}
function pvPrice(rows){const prices=rows.map(v=>Number(v.price||0));const lo=Math.min(...prices),hi=Math.max(...prices);return 'NT$ '+lo.toLocaleString('zh-TW')+(hi!==lo?'–'+hi.toLocaleString('zh-TW'):'')}


let variants = []
let editingId = null
let expandedProducts = new Set()
let isSavingProduct = false

const sizeOrder = {
  "XXS Size": 1,
  "XS Size": 2,
  "S Size": 3,
  "M Size": 4,
  "L Size": 5,
  "XL Size": 6,
  "XXL Size": 7,
  "2XL Size": 7,
  "3XL Size": 8
}

function sortVariants(list){
  return [...list].sort((a, b) => {

    // ① 先照品名 / 款式排
    const aGroup = String(a.group_name || "").trim()
    const bGroup = String(b.group_name || "").trim()

    const groupCompare = aGroup.localeCompare(
      bGroup,
      "zh-Hant",
      {
        numeric: true,
        sensitivity: "base"
      }
    )

    if(groupCompare !== 0){
      return groupCompare
    }

    // ② 同一品名裡，再照尺寸排
    const aName = String(a.name || "").trim()
    const bName = String(b.name || "").trim()

    const aOrder = sizeOrder[aName] ?? 999
    const bOrder = sizeOrder[bName] ?? 999

    if(aOrder !== bOrder){
      return aOrder - bOrder
    }

    // ③ 不是標準尺寸的規格再照文字排
    return aName.localeCompare(
      bName,
      "zh-Hant",
      {
        numeric: true,
        sensitivity: "base"
      }
    )
  })
}

function numberToChinese(num){
  const map = ["一","二","三","四","五","六","七","八","九","十"]
  return map[num - 1] || String(num)
}

function getStoragePathFromPublicUrl(url){
  const str = String(url || "")

  const marker = "/storage/v1/object/public/product-images/"
  const index = str.indexOf(marker)

  if(index === -1) return null

  return decodeURIComponent(str.slice(index + marker.length))
}

function setFormMode(isEdit){
  const title = document.getElementById("formTitle")
  const submitBtn = document.getElementById("submitBtn")
  const cancelBtn = document.getElementById("cancelEditBtn")

  if(title){
    title.textContent = isEdit ? "🛍 編輯商品" : "🛍 新增商品"
  }

  if(submitBtn){
    submitBtn.textContent = isEdit ? "更新商品" : "送出商品"
  }

  if(cancelBtn){
    cancelBtn.style.display = isEdit ? "inline-block" : "none"
  }
}

function toggleProductForm(forceOpen = null){
  const wrap = document.getElementById("productFormWrap")
  const btn = document.getElementById("toggleProductFormBtn")
  if(!wrap) return

  const shouldOpen = forceOpen === null
    ? wrap.classList.contains("form-collapsed")
    : forceOpen

  wrap.classList.toggle("form-collapsed", !shouldOpen)
  wrap.classList.toggle("form-expanded", shouldOpen)

  if(btn){
    btn.textContent = shouldOpen ? "－收起商品表單" : "＋新增商品"
  }
}

function keepProductFormOpen(){
  const wrap = document.getElementById("productFormWrap")
  const btn = document.getElementById("toggleProductFormBtn")
  if(!wrap) return

  wrap.classList.remove("form-collapsed")
  wrap.classList.add("form-expanded")

  if(btn){
    btn.textContent = "－收起商品表單"
  }
}

window.cancelEdit = function(){
  resetForm()

}
window.toggleProductForm = toggleProductForm
window.toggleDepositFields = function(){
  const preorderType = document.getElementById("preorder_type")?.value
  const depositBlock = document.getElementById("depositBlock")

  if(!depositBlock) return

  if(preorderType === "limited"){
    depositBlock.style.display = "block"
  }else{
    depositBlock.style.display = "none"
    document.getElementById("deposit_required").value = "false"
    document.getElementById("deposit_amount").value = 0
    toggleDepositAmount()
  }
}

window.toggleDepositAmount = function(){
  const depositRequired = document.getElementById("deposit_required")?.value === "true"
  const wrap = document.getElementById("depositAmountWrap")

  if(!wrap) return

  wrap.style.display = depositRequired ? "block" : "none"

  if(!depositRequired){
    document.getElementById("deposit_amount").value = 0
}else if(
  document.getElementById("deposit_amount").value === "" ||
  document.getElementById("deposit_amount").value === null
){
  document.getElementById("deposit_amount").value = 500
}}

async function loadSearchSeriesOptions(){
  const select = document.getElementById("searchSeries")
  if(!select) return

  const { data, error } = await supabase
    .from("product_series")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })

  if(error){
    console.error("loadSearchSeriesOptions error:", error)
    return
  }

  select.innerHTML = `<option value="">全部系列</option>`

  data.forEach(s=>{
    const option = document.createElement("option")
    option.value = s.id
    option.textContent = s.name
    select.appendChild(option)
  })
}

async function loadSeriesOptions(selectedId = ""){
  const select = document.getElementById("series_id")
  if(!select) return

  const { data, error } = await supabase
    .from("product_series")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })

  if(error){
    console.error("loadSeriesOptions error:", error)
    return
  }

  select.innerHTML = `<option value="">請選擇系列</option>`

  data.forEach(s=>{
    const option = document.createElement("option")
    option.value = s.id
    option.textContent = s.name
    if(String(selectedId) === String(s.id)){
      option.selected = true
    }
    select.appendChild(option)
  })
}

window.createSeries = async function(){
  const name = prompt("請輸入系列名稱")
  if(!name || !name.trim()) return

  const { data, error } = await supabase
    .from("product_series")
    .insert({ name: name.trim() })
    .select()
    .single()

  if(error){
    console.error("createSeries error:", error)
    alert("系列建立失敗，可能名稱重複")
    return
  }

 await loadSeriesOptions(data.id)
await loadSearchSeriesOptions()
alert("系列建立完成")
}

// ⭐ 新增規格
window.addVariant = function(){
  const id = crypto.randomUUID()

  variants.push({
    id,
    dbId: null,
    group_name: "",
    name: "",
    price: 0,
    stock: 0,
    isDeleted: false
  })

  renderVariants()
}

// ⭐ 渲染規格（修正跳掉問題）
function renderVariants(){
  const container = document.getElementById("variants")
  container.innerHTML = ""

 const visibleVariants = sortVariants(
  variants.filter(v => !v.isDeleted)
)

  if(visibleVariants.length === 0){
    container.innerHTML = `<div class="helper-text">目前尚未新增規格</div>`
    return
  }

  visibleVariants.forEach(v=>{
    const div = document.createElement("div")
    div.className = "variant"

  div.innerHTML = `
  <input
    placeholder="品名 / 款式（可不填）"
    value="${pvEscape(v.group_name || "")}"
    oninput="updateVariant('${v.id}', 'group_name', this.value)">

  <input
    placeholder="規格名稱"
    value="${pvEscape(v.name || "")}"
    oninput="updateVariant('${v.id}', 'name', this.value)">

  <input
    placeholder="價格"
    type="number"
    min="0"
    value="${v.price || 0}"
    oninput="updateVariant('${v.id}', 'price', this.value)">

  <input
    placeholder="庫存數量"
    type="number"
    min="0"
    value="${v.stock || 0}"
    oninput="updateVariant('${v.id}', 'stock', this.value)">

  <button type="button" onclick="removeVariant('${v.id}')">刪除</button>
`

    container.appendChild(div)
  })
}

window.updateVariant = function(id, field, value){
  const v = variants.find(x => String(x.id) === String(id))
  if(!v) return

  v[field] = ["price", "stock"].includes(field)
    ? Number(value)
    : value
}

window.removeVariant = function(id){
  const target = variants.find(v => String(v.id) === String(id))
  if(!target) return

  // 舊規格：不要直接刪掉，先標記刪除
  if(target.dbId){
    target.isDeleted = true
  }else{
    // 新增但還沒存進 DB 的規格，才直接移除
    variants = variants.filter(v => String(v.id) !== String(id))
  }

  renderVariants()
}

function validateProductForm(){
  const name = document.getElementById("name").value.trim()
  const series_id = document.getElementById("series_id").value || ""
  const preorder_type = document.getElementById("preorder_type").value
  const display_status = document.getElementById("display_status").value
  const preorder_deadline = document.getElementById("preorder_deadline").value
  const deposit_required = document.getElementById("deposit_required").value === "true"
  const deposit_amount = Number(document.getElementById("deposit_amount").value || 0)

  const activeVariants = variants.filter(v => !v.isDeleted)

  if(!name){
    alert("請輸入商品名稱")
    return false
  }

  if(!series_id){
    alert("請選擇商品系列")
    return false
  }

  if(display_status === "current" && !preorder_deadline){
  alert("目前限時填單商品請設定結單日期 / 時間")
  return false
}

  if(activeVariants.length === 0){
    alert("請至少新增一個規格")
    return false
  }

if(preorder_type === "limited" && deposit_required && (isNaN(deposit_amount) || deposit_amount < 0)){
  alert("限量預購若需訂金，請輸入正確的訂金金額")
  return false
}

  for(const v of activeVariants){
    if(!v.name || !v.name.trim()){
      alert("規格名稱不可空白")
      return false
    }

    if(isNaN(Number(v.price)) || Number(v.price) < 0){
      alert(`規格「${v.name || "未命名規格"}」的價格不正確`)
      return false
    }

    if(isNaN(Number(v.stock)) || Number(v.stock) < 0){
      alert(`規格「${v.name || "未命名規格"}」的庫存不正確`)
      return false
    }
  }

  return true
}

// ⭐ 儲存商品（含圖片）
window.saveProduct = async function(){

  if(isSavingProduct) return
  if(!validateProductForm()) return

  isSavingProduct = true

  const submitBtn = document.getElementById("submitBtn")
  const isEditMode = !!editingId

  if(submitBtn){
    submitBtn.disabled = true
    submitBtn.textContent = isEditMode ? "更新中..." : "送出中..."
  }

  try{

 const name = document.getElementById("name").value.trim()
const sort_order = Number(document.getElementById("sort_order").value || 9999)
const series_id = document.getElementById("series_id").value || null
const is_active = document.getElementById("is_active").value === "true"
  const preorder_type = document.getElementById("preorder_type").value
const display_status = document.getElementById("display_status").value

const preorderDeadlineInput =
  document.getElementById("preorder_deadline").value

const preorder_deadline = preorderDeadlineInput
  ? new Date(preorderDeadlineInput).toISOString()
  : null

const deposit_required =
  document.getElementById("deposit_required").value === "true"
  const deposit_amount = deposit_required
    ? Number(document.getElementById("deposit_amount").value || 0)
    : 0
  const desc = document.getElementById("desc").value.trim()
  const release_date = document.getElementById("release_date").value
  const preorder_note = document.getElementById("preorder_note").value.trim()
const payment_method = document.getElementById("payment_method").value.trim()
const second_payment_rule = document.getElementById("second_payment_rule").value

const event_registration_enabled =
  document.getElementById("event_registration_enabled").value === "true"
const shipping_method = document.getElementById("shipping_method").value.trim()

  let productId = null

  // ✏️ 更新
  if(editingId){

    const { error } = await supabase
      .from("products")
.update({
  release_date,
  name,
  sort_order,
  description: desc,
  preorder_type,
  display_status,
  preorder_deadline,
  deposit_required,
  deposit_amount,
  preorder_note,
  payment_method,
  second_payment_rule,
  event_registration_enabled,
  shipping_method,
  series_id,
  is_active
})
      .eq("id", editingId)

    if(error){
      console.error(error)
      alert("更新失敗")
      return
    }

    productId = editingId

 
   

  }else{

    // ➕ 新增
    const { data: product, error } = await supabase
      .from("products")
.insert({
  release_date,
  name,
  sort_order,
  description: desc,
  preorder_type,
  display_status,
  preorder_deadline,
  deposit_required,
  deposit_amount,
  preorder_note,
  payment_method,
  second_payment_rule,
  event_registration_enabled,
  shipping_method,
  series_id,
  is_active
})
      .select()
      .single()

    if(error){
      console.error(error)
      alert("新增失敗")
      return
    }

    productId = product.id
  }

  // ⭐ 規格同步：舊的 update、新的 insert、被刪的才 delete
  const activeVariants = variants.filter(v => !v.isDeleted)
  const deletedVariants = variants.filter(v => v.isDeleted && v.dbId)

  // 1. 更新舊規格
  for(const v of activeVariants.filter(v => v.dbId)){
   const { error: updateVariantError } = await supabase
  .from("product_variants")
  .update({
  group_name: v.group_name?.trim() || null,
  name: v.name,
  price: Number(v.price || 0),
  stock: Number(v.stock || 0),
  is_active: true
})
  .eq("id", v.dbId)

    if(updateVariantError){
      console.error("update variant error:", updateVariantError)
      alert(`規格更新失敗：${v.name || "未命名規格"}`)
      return
    }
  }

  // 2. 新增新規格
  const newVariants = activeVariants.filter(v => !v.dbId)

  if(newVariants.length > 0){
 const insertData = newVariants.map(v => ({
  product_id: productId,
  group_name: v.group_name?.trim() || null,
  name: v.name,
  price: Number(v.price || 0),
  stock: Number(v.stock || 0),
  is_active: true
}))

    const { error: insertVariantError } = await supabase
      .from("product_variants")
      .insert(insertData)

    if(insertVariantError){
      console.error("insert variant error:", insertVariantError)
      alert("新增規格失敗")
      return
    }
  }

  // 3. 刪除被移除的舊規格
 for(const v of deletedVariants){
  const { error: deactivateVariantError } = await supabase
    .from("product_variants")
    .update({
      is_active: false
    })
    .eq("id", v.dbId)

  if(deactivateVariantError){
    console.error("deactivate variant error:", deactivateVariantError)
    alert(`停用規格失敗：${v.name}`)
    return
  }
}

  // ⭐⭐⭐ 圖片上傳（修正後）

 const files = document.getElementById("images")?.files || []
const imageLabelInputs = [...document.querySelectorAll(".image-label-input")]

// 先抓目前 DB 裡原本的圖片
const { data: existingImages, error: existingImagesError } = await supabase
  .from("product_images")
  .select("*")
  .eq("product_id", productId)
  .order("sort_order")

if(existingImagesError){
  console.error("read existing images error:", existingImagesError)
  alert("讀取原圖片資料失敗")
  return
}

// 情況 A：有重新選新圖片 → 刪掉舊圖，重建圖片資料
// 情況 A：有重新選新圖片 → 刪掉舊圖，重建圖片資料
if(files.length > 0){

  // ⭐ 先刪 Storage 裡的舊圖片檔案
  const oldPaths = (existingImages || [])
    .map(img => getStoragePathFromPublicUrl(img.image_url))
    .filter(Boolean)

  if(oldPaths.length > 0){
    const { error: storageDeleteError } = await supabase.storage
      .from("product-images")
      .remove(oldPaths)

    if(storageDeleteError){
      console.error("delete old storage images error:", storageDeleteError)
      alert("刪除 Storage 舊圖片失敗：" + (storageDeleteError.message || "未知錯誤"))
      return
    }
  }

  // ⭐ 再刪 DB 裡的舊圖片紀錄
  const { error: deleteImageError } = await supabase
    .from("product_images")
    .delete()
    .eq("product_id", productId)

  if(deleteImageError){
    console.error("delete old images error:", deleteImageError)
    alert("刪除舊圖片失敗：" + (deleteImageError.message || "未知錯誤"))
    return
  }

  const imageUrls = await uploadImages(files)

  if(imageUrls.length > 0){
    const imageData = imageUrls.map((url, index) => ({
      product_id: productId,
      image_url: url,
      sort_order: index,
      image_label: imageLabelInputs[index]?.value?.trim() || `圖${numberToChinese(index + 1)}`
    }))

    const { error: imageDbError } = await supabase
      .from("product_images")
      .insert(imageData)

    if(imageDbError){
      console.error("product_images insert error:", imageDbError)
      alert("圖片資料寫入失敗：" + (imageDbError.message || "未知錯誤"))
      return
    }
  }
}

// 情況 B：沒重選圖片，但有在編輯舊圖片名稱 → 只更新 label
else if(editingId && existingImages?.length > 0){

  for(let index = 0; index < existingImages.length; index++){
    const img = existingImages[index]
    const newLabel = imageLabelInputs[index]?.value?.trim() || `圖${numberToChinese(index + 1)}`

    const { error: updateImageLabelError } = await supabase
      .from("product_images")
      .update({
        image_label: newLabel,
        sort_order: index
      })
      .eq("id", img.id)

    if(updateImageLabelError){
      console.error("update image label error:", updateImageLabelError)
      alert("圖片名稱更新失敗：" + (updateImageLabelError.message || "未知錯誤"))
      return
    }
  }
}
alert("完成 🎉")

const wasEditing = !!editingId

await loadProducts()

if(wasEditing){
  setFormMode(true)
  keepProductFormOpen()
}else{
  resetForm()
}

  } finally {
    isSavingProduct = false

    if(submitBtn){
      submitBtn.disabled = false
      submitBtn.textContent = editingId ? "更新商品" : "送出商品"
    }
  }
}

window.toggleProductVariants = function(productId){
  if(expandedProducts.has(productId)){
    expandedProducts.delete(productId)
  }else{
    expandedProducts.add(productId)
  }

  loadProducts()
}

// ⭐ 載入商品（含圖片）
window.loadProducts = async function(){

  const keyword = document.getElementById("searchKeyword")?.value.trim() || ""
  const searchSeries = document.getElementById("searchSeries")?.value || ""
  const searchStatus = document.getElementById("searchStatus")?.value || ""

let query = supabase
  .from("products")
  .select(`
    *,
    product_series (
      id,
      name
    )
  `)
  .order("created_at", { ascending: false })


  // 系列篩選
  if(searchSeries){
    query = query.eq("series_id", searchSeries)
  }

  // 狀態篩選
  if(searchStatus !== ""){
    query = query.eq("is_active", searchStatus === "true")
  }

  // 關鍵字先搜尋商品名稱 / 描述
  if(keyword){
    query = query.or(`name.ilike.%${keyword}%,description.ilike.%${keyword}%`)
  }

  const { data, error } = await query

  if(error){
    console.error("loadProducts error:", error)
    return
  }

 const container = document.getElementById("productList")
container.innerHTML = ""


for(const p of data){

 const { data: variantRows } = await supabase
  .from("product_variants")
  .select("*")
  .eq("product_id", p.id)
  .eq("is_active", true)

  const { data: images } = await supabase
    .from("product_images")
    .select("*")
    .eq("product_id", p.id)
    .order("sort_order")

  // ⭐ 前端補充關鍵字過濾：規格名稱也納入搜尋
  if(keyword){
    const textPool = [
      p.name || "",
      p.description || "",
      p.product_series?.name || "",
            ...(variantRows || []).flatMap(v => [
  v.group_name || "",
  v.name || ""
])
    ].join(" ").toLowerCase()

    if(!textPool.includes(keyword.toLowerCase())){
      continue
    }
  }

const div = document.createElement("div")
div.className = "product-item"

const isExpanded = expandedProducts.has(p.id)
const sortedVariantRows = sortVariants(variantRows || [])

const variantLines = sortedVariantRows.map(v =>
  `- ${v.group_name ? `${v.group_name} / ` : ""}${v.name} / ${v.price} / 庫存：${v.stock || 0}`
)
const hasMoreThanThree = variantLines.length > 3
const visibleVariantLines = isExpanded ? variantLines : variantLines.slice(0, 3)

div.innerHTML = `
  <div class="pv-row">
    <div class="pv-thumb">${images?.length ? `<img loading="lazy" src="${pvEscape(images[0].image_url)}" alt="商品圖片">` : '<span>無圖片</span>'}</div>
    <div class="pv-name"><b>${pvEscape(p.name)}</b><div class="small-muted">${pvEscape(p.product_series?.name || "未分類")} · 順序 ${pvEscape(p.sort_order ?? 9999)}</div>${p.event_registration_enabled === true ? '<span class="pv-event">活動登記</span>' : ''}</div>
    <div class="pv-cell"><small>售價</small><strong>${sortedVariantRows.length ? pvPrice(sortedVariantRows) : '—'}</strong><small>${sortedVariantRows.length} 筆規格</small></div>
    <div class="pv-cell"><small>庫存合計</small><strong>${sortedVariantRows.reduce((n,v)=>n+Number(v.stock||0),0)}</strong></div>
    <div class="pv-cell"><span class="${p.is_active ? 'pv-active' : 'pv-inactive'}">${p.is_active ? '上架中' : '已下架'}</span><small>${p.preorder_type === 'limited' ? '限量預購' : p.preorder_type === 'instock' ? '現貨' : '一般預購'}</small><small>${p.display_status === 'current' ? '目前限時填單' : p.display_status === 'instock' ? '現貨商品' : '持續預購'}</small></div>
    <div class="pv-cell"><small>結單時間</small><span>${p.preorder_deadline ? new Date(p.preorder_deadline).toLocaleString('zh-TW') : '未設定'}</span><small>上架：${pvEscape(p.release_date || '未設定')}</small></div>
    <div class="pv-actions"><button type="button" onclick="editProduct('${p.id}')">編輯</button><button type="button" class="btn-danger" onclick="deleteProduct('${p.id}')">刪除</button><button type="button" class="toggle-variants-btn" onclick="toggleProductVariants('${p.id}')">${isExpanded ? '▲ 收合' : '▼ 詳情'}</button></div>
  </div>
  <div class="pv-variants"><div class="pv-variant-head"><span>品名／款式</span><span>規格</span><span>售價</span><span>庫存</span></div>${(isExpanded ? sortedVariantRows : sortedVariantRows.slice(0,3)).map(v=>`<div class="pv-variant-line"><span>${pvEscape(v.group_name || '—')}</span><span>${pvEscape(v.name)}</span><span>NT$ ${Number(v.price||0).toLocaleString('zh-TW')}</span><span>${Number(v.stock||0)}</span></div>`).join('')}${!isExpanded && hasMoreThanThree ? `<button class="toggle-variants-btn" type="button" onclick="toggleProductVariants('${p.id}')">展開其餘 ${variantLines.length-3} 筆</button>` : ''}</div>
  ${isExpanded ? `<div class="pv-detail"><div><b>販售資訊</b><div>二補：${p.second_payment_rule === 'required' ? '需要二補' : p.second_payment_rule === 'possible' ? '如產生額外費用需二補' : '不用二補'}</div><div>訂金：${p.deposit_required ? 'NT$ '+Number(p.deposit_amount||0) : '不需訂金'}</div><div>付款：${pvEscape(p.payment_method || '未設定')}</div><div>配送：${pvEscape(p.shipping_method || '未設定')}</div><div>建立時間：${new Date(p.created_at).toLocaleString()}</div></div><div><b>商品描述／預購說明</b><div class="pv-description">${pvEscape(p.description || '—')}</div><div class="pv-description">${pvEscape(p.preorder_note || '')}</div></div><div class="pv-gallery">${(images||[]).map(img=>`<figure><img loading="lazy" src="${pvEscape(img.image_url)}" alt="商品圖片"><figcaption>${pvEscape(img.image_label||'')}</figcaption></figure>`).join('')}</div></div>` : ''}
`

  container.appendChild(div)
}

if(!container.innerHTML){
  container.innerHTML = `<div style="color:#666;">查無符合商品</div>`
}
}

// ⭐ 編輯
window.editProduct = async function(id){

  editingId = id
  setFormMode(true)
  
  toggleProductForm(true)
const formCard = document.querySelector(".product-form-card")
if(formCard){
  formCard.scrollIntoView({
    behavior: "smooth",
    block: "start"
  })
}


  const { data: product, error: productError } = await supabase
    .from("products")
    .select("*")
    .eq("id", id)
    .single()

  if(productError || !product){
    console.error("editProduct product error:", productError)
    alert("讀取商品失敗")
    return
  }

 const { data: vData, error: variantReadError } = await supabase
  .from("product_variants")
  .select("*")
  .eq("product_id", id)
  .eq("is_active", true)

  if(variantReadError){
    console.error("editProduct variants error:", variantReadError)
    alert("讀取商品規格失敗")
    return
  }

  const { data: images, error: imageReadError } = await supabase
    .from("product_images")
    .select("*")
    .eq("product_id", id)
    .order("sort_order")

  if(imageReadError){
    console.error("editProduct images error:", imageReadError)
    alert("讀取商品圖片失敗")
    return
  }

document.getElementById("release_date").value = product.release_date || ""
document.getElementById("name").value = product.name || ""
document.getElementById("sort_order").value = product.sort_order || 9999
document.getElementById("desc").value = product.description || ""
document.getElementById("preorder_type").value = product.preorder_type || "normal"
document.getElementById("display_status").value = product.display_status || "ongoing"
if(product.preorder_deadline){
  const deadline = new Date(product.preorder_deadline)

  const localDeadline = new Date(
    deadline.getTime() - deadline.getTimezoneOffset() * 60000
  )
    .toISOString()
    .slice(0, 16)

  document.getElementById("preorder_deadline").value = localDeadline
}else{
  document.getElementById("preorder_deadline").value = ""
}
document.getElementById("deposit_required").value = String(product.deposit_required || false)
document.getElementById("deposit_amount").value = product.deposit_amount || 0
document.getElementById("preorder_note").value = product.preorder_note || ""
document.getElementById("payment_method").value = product.payment_method || ""
document.getElementById("second_payment_rule").value = product.second_payment_rule || "none"
document.getElementById("event_registration_enabled").value =
  String(product.event_registration_enabled === true)
document.getElementById("shipping_method").value = product.shipping_method || ""
document.getElementById("is_active").value = String(product.is_active)

toggleDepositFields()
toggleDepositAmount()

await loadSeriesOptions(product.series_id || "")

variants = vData.map(v => ({
  id: crypto.randomUUID(),
  dbId: v.id,
  group_name: v.group_name || "",
  name: v.name,
  price: Number(v.price || 0),
  stock: Number(v.stock || 0),
  isDeleted: false
}))

  renderVariants()

// ⭐ 顯示圖片（加在 renderVariants() 下面）
const preview = document.getElementById("preview")

if(preview){
  preview.innerHTML = ""

  images.forEach((img, index) => {
    const div = document.createElement("div")

    div.innerHTML = `
      <img src="${img.image_url}" style="width:80px;"><br>
      <input
        type="text"
        class="image-label-input"
        data-index="${index}"
        value="${img.image_label || `圖${numberToChinese(index + 1)}`}"
        placeholder="例如：圖一"
      >
        <button type="button"
    onclick="deleteImage('${img.id}')"
    style="margin-top:4px; color:red;">
    刪除
  </button>
`
    

    preview.appendChild(div)
  })
}


}

// ⭐ 刪除
window.deleteProduct = async function(id){

  if(!confirm("確定刪除？")) return

  const { error } = await supabase
    .from("products")
    .delete()
    .eq("id", id)

  if(error){
    console.error("deleteProduct error:", error)
    alert("刪除失敗")
    return
  }

  loadProducts()
}

// ⭐ 重置
function resetForm(){
 document.getElementById("release_date").value = ""
document.getElementById("name").value = ""
document.getElementById("sort_order").value = 9999
document.getElementById("desc").value = ""
  document.getElementById("preorder_type").value = "normal"
document.getElementById("display_status").value = "current"
document.getElementById("preorder_deadline").value = ""
document.getElementById("deposit_required").value = "false"
  document.getElementById("deposit_amount").value = 0
  document.getElementById("preorder_note").value = ""
document.getElementById("payment_method").value = ""
document.getElementById("second_payment_rule").value = "none"
document.getElementById("event_registration_enabled").value = "false"
document.getElementById("shipping_method").value = ""
  document.getElementById("series_id").value = ""
  document.getElementById("is_active").value = "true"
  document.getElementById("images").value = ""
  document.getElementById("preview").innerHTML = ""

  toggleDepositFields()
  toggleDepositAmount()

  variants = []
  editingId = null
  renderVariants()
  setFormMode(false)
}

// ⭐ 初始化
init()

async function init(){
  await loadSeriesOptions()
  await loadSearchSeriesOptions()
  await loadProducts()

  setFormMode(false)
  toggleDepositFields()
  toggleDepositAmount()


  document.getElementById("searchKeyword")
    ?.addEventListener("keydown", (e)=>{
      if(e.key === "Enter"){
        loadProducts()
      }
    })

  document.getElementById("searchSeries")
    ?.addEventListener("change", loadProducts)

  document.getElementById("searchStatus")
    ?.addEventListener("change", loadProducts)
}

// ⭐ 上傳圖片
async function uploadImages(files){

  const urls = []

  for(const file of files){

    const fileExt = file.name.split(".").pop()
    const fileName = `products/${crypto.randomUUID()}.${fileExt}`

    const { error } = await supabase.storage
      .from("product-images")
      .upload(fileName, file, {
        upsert: false
      })

    if(error){
      console.error("storage upload error:", error)
      alert("圖片上傳失敗：" + (error.message || "未知錯誤"))
      continue
    }

    const { data } = supabase
      .storage
      .from("product-images")
      .getPublicUrl(fileName)

    urls.push(data.publicUrl)
  }

  return urls
}

window.previewImages = function(){
  const files = document.getElementById("images")?.files || []
  const preview = document.getElementById("preview")

  if(!preview) return

  preview.innerHTML = ""

  Array.from(files).forEach((file, index) => {
    const reader = new FileReader()

    reader.onload = function(e){
      const div = document.createElement("div")

      div.innerHTML = `
        <img src="${e.target.result}" style="width:80px;"><br>
        <input
          type="text"
          class="image-label-input"
          data-index="${index}"
          value="圖${numberToChinese(index + 1)}"
          placeholder="例如：圖一"
        >
      `

      preview.appendChild(div)
    }

    reader.readAsDataURL(file)
  })
}

window.deleteImage = async function(imageId){

  const ok = confirm("確定要刪除這張圖片嗎？")
  if(!ok) return

  // ⭐ 先讀取這張圖片資料，取得 image_url
  const { data: img, error: readError } = await supabase
    .from("product_images")
    .select("*")
    .eq("id", imageId)
    .single()

  if(readError || !img){
    console.error("read image error:", readError)
    alert("讀取圖片資料失敗")
    return
  }

  // ⭐ 刪 Storage 檔案
  const storagePath = getStoragePathFromPublicUrl(img.image_url)

  if(storagePath){
    const { error: storageDeleteError } = await supabase.storage
      .from("product-images")
      .remove([storagePath])

    if(storageDeleteError){
      console.error("delete storage image error:", storageDeleteError)
      alert("刪除 Storage 圖片失敗：" + (storageDeleteError.message || "未知錯誤"))
      return
    }
  }

  // ⭐ 再刪 DB 紀錄
  const { error } = await supabase
    .from("product_images")
    .delete()
    .eq("id", imageId)

  if(error){
    console.error("delete image error:", error)
    alert("刪除圖片資料失敗")
    return
  }

  alert("已刪除")

  if(editingId){
    await editProduct(editingId)
  }
}