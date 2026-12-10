import { supabase } from "./supabase.js"

// ========================================
// 貨態設定
// ========================================

const STAGES = {
  order_open: "開單中",
  order_closed: "已結單",
  official_pending: "等待官方出貨",
  warehouse: "已到集運倉",
  packing: "打包回台中",
  customs: "等待清關",
  checking: "點貨中",
  ready_to_order: "等待客人下單",
  preparing_shipment: "準備出貨",
  completed: "已完成"
}

let seriesList = []
let trackingList = []

let selectedIds = new Set()
let dirtyIds = new Set()

let busy = false

const $ = id => document.getElementById(id)

// ========================================
// 初始化
// ========================================

checkAdminAndInitialize()

async function checkAdminAndInitialize(){

  const container =
    document.querySelector(".tracking-admin")

  container.inert = true

  const { data, error } =
    await supabase.auth.getUser()

  const adminIds = [
    "6dfc15fc-dacc-4515-ae56-49a8722fe534",
    "fa754f11-9a7e-4ced-8cbb-da30f01292e0"
  ]

  if(
    error ||
    !data?.user ||
    !adminIds.includes(data.user.id)
  ){

    alert("請先登入管理員帳號，再使用貨態管理功能。")

    return

  }

  await initialize()

  container.inert = false

}

async function initialize(){

  setupStageOptions()
  setupEvents()

  $("batchLabel").value = getMonth()
  $("stage").value = "order_open"

  await Promise.all([
    loadProductSeries(),
    loadTrackingList()
  ])
}

function setupStageOptions(){

  const options = Object.entries(STAGES)
    .map(([value, label]) =>
      `<option value="${value}">${label}</option>`
    ).join("")

  $("stage").innerHTML = options

  $("filterStage").innerHTML =
    `<option value="">全部貨態</option>` + options

  $("batchStage").innerHTML =
    `<option value="">選擇批次修改貨態</option>` + options
}

// ========================================
// 共用函式
// ========================================

function escapeHtml(value = ""){

  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;")
}

function getMonth(value = new Date()){

  // 日期型態直接取年月，避免時區偏移
  if(
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value)
  ){
    return value.slice(0, 7)
  }

  const date = new Date(value)

  if(Number.isNaN(date.getTime())){
    return ""
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit"
  }).formatToParts(date)

  const year = parts.find(p => p.type === "year").value
  const month = parts.find(p => p.type === "month").value

  return `${year}-${month}`
}

function normalizeMonth(value){

  return String(value || "")
    .replaceAll("/", "-")
    .slice(0, 7)
}

function validMonth(value){

  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

function formatDate(value){

  if(!value) return "-"

  return new Date(value).toLocaleString("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  })
}

function stageOptions(current){

  return Object.entries(STAGES)
    .map(([value, label]) => `
      <option value="${value}"
        ${current === value ? "selected" : ""}>
        ${label}
      </option>
    `).join("")
}

// ========================================
// 讀取目前上架商品系列
// ========================================

async function loadProductSeries(){

  const { data: products, error } =
    await supabase
      .from("products")
      .select(`
        id,
        series_id,
        name,
        is_active,
        display_status,
        release_date,
        created_at
      `)
      .order("is_active", { ascending: false })
      .order("created_at", { ascending: false })

  if(error){
    console.error(error)
    alert("讀取商品失敗")
    return
  }

  seriesList = (products || []).map(item => {

    return {
      ...item,
      defaultMonth:
        getMonth(item.release_date || item.created_at || new Date())
        || getMonth()
    }

  })

  const activeProducts = seriesList.filter(
    item => item.is_active
  )

  const inactiveProducts = seriesList.filter(
    item => !item.is_active
  )

  $("seriesSelect").innerHTML = `
    <option value="">請選擇商品</option>

    <optgroup label="目前上架中">

      ${activeProducts.map(item => `
        <option value="${escapeHtml(item.id)}">
          ${escapeHtml(item.name)}
        </option>
      `).join("")}

    </optgroup>

    <optgroup label="已下架商品">

      ${inactiveProducts.map(item => `
        <option value="${escapeHtml(item.id)}">
          ${escapeHtml(item.name)}（已下架）
        </option>
      `).join("")}

    </optgroup>

    <option value="manual">
      ＋ 手動輸入其他商品
    </option>
  `
}

// ========================================
// 選擇商品系列
// ========================================

function handleSeriesChange(){

  const id = $("seriesSelect").value

  $("manualSeriesGroup").style.display =
    id === "manual" ? "" : "none"

  if(id === "manual"){

    $("seriesName").value = ""
    $("batchLabel").value = getMonth()
    return
  }

  const series = seriesList.find(s => s.id === id)

  $("seriesName").value = series?.name || ""

  $("batchLabel").value =
    series?.defaultMonth || getMonth()
}

// ========================================
// 新增貨態
// ========================================

window.addTracking = async function(){

  if(busy) return

  const selectedSeries = $("seriesSelect").value

  const series = seriesList.find(
    item => item.id === selectedSeries
  )

 const product_id = series?.id || null
const series_id = series?.series_id || null

  const series_name =
    selectedSeries === "manual"
      ? $("seriesName").value.trim()
      : series?.name || ""

  const batch_label = $("batchLabel").value
  const stage = $("stage").value
  const status_note = $("statusNote").value.trim()
  const sort_order = Number($("sortOrder").value || 0)

  if(!series_name || !validMonth(batch_label)){
    alert("請選擇商品系列並填寫正確的批次月份")
    return
  }

  if(!STAGES[stage] || !Number.isInteger(sort_order)){
    alert("請確認貨態及排序")
    return
  }

  setBusy(true)

  try{

    const { data, error } = await supabase
      .from("tracking_status")
      .insert({
  product_id,
  series_id,
  series_name,
  batch_label,
  stage,
  status_note,
  sort_order,
  is_active: true,
  updated_at: new Date().toISOString()
})
      .select()
      .single()

    if(error) throw error

    trackingList.push(data)

    resetForm()
    refreshMonthOptions()
    renderTrackingList()

    alert("新增成功")

  }catch(error){

    console.error(error)
    alert("新增失敗：" + error.message)

  }finally{

    setBusy(false)
  }
}

// ========================================
// 讀取貨態
// ========================================

async function loadTrackingList(){

  const { data, error } = await supabase
    .from("tracking_status")
    .select("*")
    .order("batch_label", { ascending: false })
    .order("sort_order", { ascending: true })
    .order("updated_at", { ascending: false })

  if(error){
    console.error(error)
    $("trackingList").innerHTML = `
      <tr>
        <td colspan="9" class="empty-text">
          貨態讀取失敗，請重新整理
        </td>
      </tr>
    `
    return
  }

  trackingList = data || []

  selectedIds.clear()
  dirtyIds.clear()

  refreshMonthOptions()
  renderTrackingList()
}

// ========================================
// 月份篩選選項
// ========================================

function refreshMonthOptions(){

  const current = $("filterMonth").value

  const months = [...new Set(
    trackingList
      .map(row => normalizeMonth(row.batch_label))
      .filter(Boolean)
  )].sort().reverse()

  $("filterMonth").innerHTML = `
    <option value="">全部月份</option>

    ${months.map(month => `
      <option value="${escapeHtml(month)}">
        ${escapeHtml(month.replace("-", " 年 "))} 月
      </option>
    `).join("")}
  `

  if(months.includes(current)){
    $("filterMonth").value = current
  }
}

// ========================================
// 篩選及排序
// ========================================

function getVisibleRows(){

  const keyword =
    $("searchTracking").value.trim().toLowerCase()

  const month = $("filterMonth").value
  const stage = $("filterStage").value
  const showCompleted = $("showCompleted").checked

  return trackingList
    .filter(row => {

      if(
        !showCompleted &&
        !dirtyIds.has(row.id) &&
        stage !== "completed" &&
        row.stage === "completed"
      ){
        return false
      }

      if(
        month &&
        normalizeMonth(row.batch_label) !== month
      ){
        return false
      }

      if(stage && row.stage !== stage){
        return false
      }

      const content = `
        ${row.series_name || ""}
        ${row.status_note || ""}
        ${row.batch_label || ""}
      `.toLowerCase()

      return content.includes(keyword)

    })
    .sort((a, b) => {

      const monthCompare =
        normalizeMonth(b.batch_label)
          .localeCompare(normalizeMonth(a.batch_label))

      if(monthCompare !== 0) return monthCompare

      return Number(a.sort_order || 0) -
             Number(b.sort_order || 0)
    })
}

// ========================================
// 渲染 Excel 表格
// ========================================

function renderTrackingList(){

  const rows = getVisibleRows()

  // 避免篩選後仍選取看不見的資料
  const visibleIds = new Set(rows.map(row => row.id))

  selectedIds = new Set(
    [...selectedIds].filter(id => visibleIds.has(id))
  )

  if(rows.length === 0){

    $("trackingList").innerHTML = `
      <tr>
        <td colspan="9" class="empty-text">
          目前沒有符合條件的貨態資料
        </td>
      </tr>
    `

  }else{

    $("trackingList").innerHTML = rows.map(row => {

      const id = escapeHtml(row.id)

      const colorClass = STAGES[row.stage]
        ? `stage-${row.stage}`
        : ""

      return `
        <tr data-id="${id}"
            class="
              ${dirtyIds.has(row.id) ? "is-dirty" : ""}
              ${row.is_active ? "" : "is-hidden"}
            ">

          <td class="center-cell">
            <input type="checkbox"
                   data-role="select-row"
                   ${selectedIds.has(row.id) ? "checked" : ""}>
          </td>

          <td>
            <input type="month"
                   data-field="batch_label"
                   value="${escapeHtml(normalizeMonth(row.batch_label))}">
          </td>

          <td class="series-cell">
            ${escapeHtml(row.series_name)}
          </td>

          <td>
            <select data-field="stage"
                    class="${colorClass}">
              ${stageOptions(row.stage)}
            </select>
          </td>

          <td>
            <input type="text"
                   data-field="status_note"
                   value="${escapeHtml(row.status_note)}"
                   placeholder="備註">
          </td>

          <td>
            <input type="number"
                   data-field="sort_order"
                   value="${Number(row.sort_order || 0)}">
          </td>

          <td class="center-cell">
            <input type="checkbox"
                   data-field="is_active"
                   ${row.is_active ? "checked" : ""}>
          </td>

          <td class="date-cell">
            ${escapeHtml(formatDate(row.updated_at))}
          </td>

          <td>
            <button type="button"
                    class="delete-btn"
                    data-role="delete-row">
              刪除
            </button>
          </td>

        </tr>
      `

    }).join("")
  }

  $("recordCount").textContent =
    `共 ${rows.length} 筆`

  updateSummary()
  updateSelectedCount()
  updateDirtyCount()
}

// ========================================
// 表格直接編輯
// ========================================

function handleTableEdit(event){

  const input = event.target
  const field = input.dataset.field
  const tr = input.closest("tr[data-id]")

  if(!tr || !field) return

  const row = trackingList.find(
    item => item.id === tr.dataset.id
  )

  if(!row) return

  let value = input.value

  if(field === "sort_order"){
    value = Number(value || 0)
  }

  if(field === "is_active"){
    value = input.checked

    tr.classList.toggle("is-hidden", !value)
  }

  if(field === "stage"){

    input.className =
      STAGES[value] ? `stage-${value}` : ""
  }

  row[field] = value

  dirtyIds.add(row.id)
  tr.classList.add("is-dirty")

  updateDirtyCount()
  updateSummary()
}

// ========================================
// 勾選及批次修改
// ========================================

function updateSelectedCount(){

  const visible = getVisibleRows()

  $("selectedCount").textContent =
    `已選取 ${selectedIds.size} 筆`

  const selectedVisible = visible.filter(
    row => selectedIds.has(row.id)
  ).length

  $("selectAll").checked =
    visible.length > 0 &&
    selectedVisible === visible.length

  $("selectAll").indeterminate =
    selectedVisible > 0 &&
    selectedVisible < visible.length
}

window.applyBatchStage = function(){

  if(busy) return

  const stage = $("batchStage").value

  if(!STAGES[stage]){
    alert("請先選擇要修改的貨態")
    return
  }

  if(selectedIds.size === 0){
    alert("請先勾選要修改的資料")
    return
  }

  for(const row of trackingList){

    if(selectedIds.has(row.id)){

      row.stage = stage
      dirtyIds.add(row.id)
    }
  }

  renderTrackingList()
}

// ========================================
// 儲存修改
// ========================================

window.saveTrackingChanges = async function(){

  if(busy) return

  if(dirtyIds.size === 0){
    alert("目前沒有需要儲存的變更")
    return
  }

  const changes = trackingList.filter(
    row => dirtyIds.has(row.id)
  )

  for(const row of changes){

    if(!validMonth(row.batch_label)){
      alert(`請確認 ${row.series_name} 的批次月份`)
      return
    }

    if(
      !STAGES[row.stage] ||
      !Number.isInteger(Number(row.sort_order))
    ){
      alert(`請確認 ${row.series_name} 的貨態或排序`)
      return
    }
  }

  if(!confirm(`確定儲存 ${changes.length} 筆修改？`)){
    return
  }

  setBusy(true)

  let successCount = 0
  const failed = []

  try{

    for(const row of changes){

      try{

        const { data, error } = await supabase
          .from("tracking_status")
          .update({
            batch_label: row.batch_label,
            stage: row.stage,
            status_note: row.status_note || "",
            sort_order: Number(row.sort_order || 0),
            is_active: row.is_active,
            updated_at: new Date().toISOString()
          })
          .eq("id", row.id)
          .select()
          .single()

        if(error) throw error

        Object.assign(row, data)

        dirtyIds.delete(row.id)
        successCount++

      }catch(error){

        console.error(error)
        failed.push(row.series_name)
      }
    }

    selectedIds.clear()

    refreshMonthOptions()
    renderTrackingList()

    if(failed.length > 0){

      alert(
        `成功儲存 ${successCount} 筆\n` +
        `失敗 ${failed.length} 筆：\n` +
        failed.join("\n") +
        "\n失敗資料仍保留，請重新儲存。"
      )

    }else{

      alert(`成功儲存 ${successCount} 筆貨態`)
    }

  }finally{

    setBusy(false)
  }
}

// ========================================
// 刪除貨態
// ========================================

window.deleteTracking = async function(id){

  if(busy) return

  const row = trackingList.find(item => item.id === id)

  if(!row) return

  if(!confirm(
    `確定刪除這筆貨態？\n` +
    `${row.batch_label} ${row.series_name}`
  )){
    return
  }

  setBusy(true)

  try{

    const { data, error } = await supabase
      .from("tracking_status")
      .delete()
      .eq("id", id)
      .select("id")
      .single()

    if(error) throw error

    trackingList = trackingList.filter(
      item => item.id !== data.id
    )

    selectedIds.delete(id)
    dirtyIds.delete(id)

    refreshMonthOptions()
    renderTrackingList()

  }catch(error){

    console.error(error)
    alert("刪除失敗：" + error.message)

  }finally{

    setBusy(false)
  }
}

// ========================================
// 統計區
// ========================================

function updateSummary(){

  $("countTotal").textContent = trackingList.length

  $("countOpen").textContent =
    trackingList.filter(
      row => row.stage === "order_open"
    ).length

  $("countCompleted").textContent =
    trackingList.filter(
      row => row.stage === "completed"
    ).length

  $("countProcessing").textContent =
    trackingList.filter(row =>
      row.stage !== "order_open" &&
      row.stage !== "completed"
    ).length
}

function updateDirtyCount(){

  $("dirtyCount").textContent =
    dirtyIds.size > 0
      ? `尚有 ${dirtyIds.size} 筆未儲存變更`
      : "尚無未儲存變更"

  $("dirtyCount").style.color =
    dirtyIds.size > 0 ? "#d96b2b" : "#9a8576"
}

// ========================================
// 重置新增表單
// ========================================

function resetForm(){

  $("seriesSelect").value = ""
  $("seriesName").value = ""

  $("manualSeriesGroup").style.display = "none"

  $("batchLabel").value = getMonth()
  $("stage").value = "order_open"
  $("statusNote").value = ""
  $("sortOrder").value = "0"
}

function setBusy(value){

  busy = value

  document.querySelector(".tracking-admin").inert = value
}

// ========================================
// 事件綁定
// ========================================

function setupEvents(){

  $("seriesSelect").addEventListener(
    "change", handleSeriesChange
  )

  $("searchTracking").addEventListener(
    "input", renderTrackingList
  )

  $("filterMonth").addEventListener(
    "change", renderTrackingList
  )

  $("filterStage").addEventListener(
    "change", renderTrackingList
  )

  $("showCompleted").addEventListener(
    "change", renderTrackingList
  )

  $("selectAll").addEventListener("change", event => {

    const rows = getVisibleRows()

    for(const row of rows){

      if(event.target.checked){

        selectedIds.add(row.id)

      }else{

        selectedIds.delete(row.id)
      }
    }

    renderTrackingList()
  })

  $("trackingList").addEventListener("input", event => {

    if(event.target.dataset.field === "status_note"){
      handleTableEdit(event)
    }
  })

  $("trackingList").addEventListener("change", event => {

    const input = event.target
    const tr = input.closest("tr[data-id]")

    if(!tr) return

    if(input.dataset.role === "select-row"){

      if(input.checked){

        selectedIds.add(tr.dataset.id)

      }else{

        selectedIds.delete(tr.dataset.id)
      }

      updateSelectedCount()
      return
    }

    handleTableEdit(event)
  })

  $("trackingList").addEventListener("click", event => {

    const button = event.target.closest(
      '[data-role="delete-row"]'
    )

    if(!button) return

    const tr = button.closest("tr[data-id]")

    if(tr){
      deleteTracking(tr.dataset.id)
    }
  })

  // 避免修改後忘記儲存就離開頁面
  window.addEventListener("beforeunload", event => {

    if(dirtyIds.size > 0){

      event.preventDefault()
      event.returnValue = ""
    }
  })
}