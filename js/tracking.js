import { supabase } from "./supabase.js"

// ========================================
// 貨態設定（與後台一致）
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

let trackingData = []

const $ = id => document.getElementById(id)

// ========================================
// 初始化
// ========================================

initialize()

async function initialize(){

  setupStageOptions()
  setupEvents()

  await loadTrackingStatus()
}

// ========================================
// HTML 安全處理
// ========================================

function escapeHtml(value = ""){

  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;")
}

// ========================================
// 日期格式
// ========================================

function normalizeMonth(value){

  const text = String(value || "").trim()

  const match = text.match(
    /^(\d{4})[-/年]\s*(\d{1,2})(?:月)?$/
  )

  if(!match) return text

  return `${match[1]}-${match[2].padStart(2, "0")}`
}

function formatMonth(value){

  const month = normalizeMonth(value)

  if(!/^\d{4}-\d{2}$/.test(month)){
    return month || "其他月份"
  }

  const [year, m] = month.split("-")

  return `${year} 年 ${Number(m)} 月`
}

function formatDate(value){

  if(!value) return "--"

  const date = new Date(value)

  if(Number.isNaN(date.getTime())){
    return "--"
  }

  const parts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date)

  const get = type =>
    parts.find(p => p.type === type)?.value || ""

  return (
    `${get("year")}/${get("month")}/${get("day")} ` +
    `${get("hour")}:${get("minute")}`
  )
}

// ========================================
// 讀取公開貨態
// ========================================

async function loadTrackingStatus(){

  const { data, error } = await supabase
    .from("tracking_status")
    .select(`
      id,
      batch_label,
      series_name,
      stage,
      status_note,
      sort_order,
      updated_at
    `)
    .eq("is_active", true)
    .order("batch_label", { ascending: false })
    .order("sort_order", { ascending: true })
    .order("updated_at", { ascending: false })

  if(error){

    console.error("載入貨態失敗：", error)

    $("trackingList").innerHTML = `
      <div class="tracking-empty">
        貨態資料暫時無法載入，
        請稍後重新整理頁面。
      </div>
    `

    $("lastUpdated").textContent =
      "🕒 最後更新：暫時無法取得"

    return
  }

  trackingData = data || []

  setupMonthOptions()
  updateLastUpdated()
  renderTrackingList()
}

// ========================================
// 貨態篩選選項
// ========================================

function setupStageOptions(){

  $("filterStage").innerHTML = `
    <option value="">全部貨態</option>

    ${Object.entries(STAGES).map(([value, label]) => `
      <option value="${value}">
        ${label}
      </option>
    `).join("")}
  `
}

// ========================================
// 月份篩選選項
// ========================================

function setupMonthOptions(){

  const months = [...new Set(
    trackingData.map(row =>
      normalizeMonth(row.batch_label)
    )
  )]
    .filter(Boolean)
    .sort()
    .reverse()

  $("filterMonth").innerHTML = `
    <option value="">全部月份</option>

    ${months.map(month => `
      <option value="${escapeHtml(month)}">
        ${escapeHtml(formatMonth(month))}
      </option>
    `).join("")}
  `
}

// ========================================
// 全部公開貨態的最新更新時間
// ========================================

function updateLastUpdated(){

  if(trackingData.length === 0){

    $("lastUpdated").textContent =
      "🕒 最後更新：尚無公告"

    return
  }

  const latest = trackingData
    .map(row => new Date(row.updated_at).getTime())
    .filter(Number.isFinite)
    .reduce((max, time) => Math.max(max, time), -Infinity)

  $("lastUpdated").textContent =
    Number.isFinite(latest)
      ? `🕒 最後更新：${formatDate(latest)}`
      : "🕒 最後更新：--"
}

// ========================================
// 搜尋及篩選
// ========================================

function getFilteredRows(){

  const keyword =
    $("trackingSearch").value.trim().toLowerCase()

  const selectedMonth = $("filterMonth").value

  const selectedStage = $("filterStage").value

  const showCompleted = $("showCompleted").checked

  return trackingData.filter(row => {

    // 預設隱藏已完成
    if(
      !showCompleted &&
      selectedStage !== "completed" &&
      row.stage === "completed"
    ){
      return false
    }

    // 月份篩選
    if(
      selectedMonth &&
      normalizeMonth(row.batch_label) !== selectedMonth
    ){
      return false
    }

    // 貨態篩選
    if(
      selectedStage &&
      row.stage !== selectedStage
    ){
      return false
    }

    // 關鍵字搜尋
    const content = `
      ${row.series_name || ""}
      ${row.batch_label || ""}
      ${row.status_note || ""}
    `.toLowerCase()

    return content.includes(keyword)

  }).sort((a, b) => {

    // 月份由新到舊
    const monthCompare =
      normalizeMonth(b.batch_label)
        .localeCompare(normalizeMonth(a.batch_label))

    if(monthCompare !== 0){
      return monthCompare
    }

    // 同月份依照後台設定的排序
    const sortCompare =
      Number(a.sort_order || 0) -
      Number(b.sort_order || 0)

    if(sortCompare !== 0){
      return sortCompare
    }

    // 相同排序時，最新更新的在前面
    return new Date(b.updated_at) -
           new Date(a.updated_at)
  })
}

// ========================================
// 顯示貨態列表
// ========================================

function renderTrackingList(){

  const rows = getFilteredRows()

  $("trackingCount").textContent =
    `共 ${rows.length} 筆貨態`

  if(rows.length === 0){

    $("trackingList").innerHTML = `
      <div class="tracking-empty">
        🔎 目前沒有符合條件的貨態資料
      </div>
    `

    return
  }

  // 依照批次月份分組
  const groups = new Map()

  for(const row of rows){

    const month = normalizeMonth(row.batch_label)

    if(!groups.has(month)){
      groups.set(month, [])
    }

    groups.get(month).push(row)
  }

  $("trackingList").innerHTML =
    [...groups.entries()].map(([month, items]) => `

      <section class="month-section">

        <div class="month-heading">

          <div class="month-title">
            ${escapeHtml(formatMonth(month))}
          </div>

          <div class="month-count">
            ${items.length} 筆商品
          </div>

        </div>

        <div class="month-card">

          ${items.map(row => {

            const knownStage =
              Object.hasOwn(STAGES, row.stage)

            const stageName = knownStage
              ? STAGES[row.stage]
              : "其他狀態"

            const stageClass = knownStage
              ? `stage-${row.stage}`
              : "stage-unknown"

            return `
              <article class="tracking-item">

                <div class="tracking-item-main">

                  <div class="tracking-product-name">
                    ${escapeHtml(row.series_name)}
                  </div>

                  <div class="tracking-stage ${stageClass}">
                    ${escapeHtml(stageName)}
                  </div>

                </div>

                ${row.status_note ? `
                  <div class="tracking-note">
                    備註：${escapeHtml(row.status_note)}
                  </div>
                ` : ""}

                <div class="tracking-date">
                  🕒 最後更新：
                  ${escapeHtml(formatDate(row.updated_at))}
                </div>

              </article>
            `

          }).join("")}

        </div>

      </section>

    `).join("")
}

// ========================================
// 事件綁定
// ========================================

function setupEvents(){

  $("trackingSearch").addEventListener(
    "input",
    renderTrackingList
  )

  $("filterMonth").addEventListener(
    "change",
    renderTrackingList
  )

  $("filterStage").addEventListener(
    "change",
    renderTrackingList
  )

  $("showCompleted").addEventListener(
    "change",
    renderTrackingList
  )
}