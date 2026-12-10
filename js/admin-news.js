import { supabase } from "./supabase.js"


// ========================================
// 基本設定
// ========================================

const ADMIN_IDS = new Set([
  "6dfc15fc-dacc-4515-ae56-49a8722fe534",
  "fa754f11-9a7e-4ced-8cbb-da30f01292e0"
])

const BUCKET = "news-images"

const EVENT_TYPES = {
  announcement: "一般公告",
  promotion: "優惠活動",
  giveaway: "抽獎活動",
  group_buy: "限定開團",
  holiday: "休假公告",
  other: "其他活動"
}

const STATUS_LABELS = {
  active: "公開中",
  upcoming: "即將開始",
  ended: "已結束",
  hidden: "未公開"
}

const IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
}

const $ = id => document.getElementById(id)

let eventList = []
let editingId = null
let currentImageUrl = null
let selectedImage = null
let previewObjectUrl = null
let busy = false
let authorized = false

initialize()


// ========================================
// 初始化及管理員驗證
// ========================================

async function initialize(){

  try{

    const { data, error } =
      await supabase.auth.getUser()

    if(
      error ||
      !data?.user ||
      !ADMIN_IDS.has(data.user.id)
    ){
      $("authMessage").textContent =
        "請先使用管理員帳號登入，再開啟活動管理頁面。"

      return
    }

    authorized = true

    $("authMessage").hidden = true
    $("adminContent").hidden = false

    setupEvents()

    await loadEvents()

    supabase.auth.onAuthStateChange((event, session) => {

      if(
        !session?.user ||
        !ADMIN_IDS.has(session.user.id)
      ){
        authorized = false
        $("adminContent").hidden = true
        $("authMessage").hidden = false
        $("authMessage").textContent =
          "登入已失效，請重新登入後再開啟此頁。"
      }

    })

    setInterval(() => {
      if(authorized && !busy){
        renderEvents()
      }
    }, 60000)

  }catch(error){

    console.error(error)

    $("authMessage").textContent =
      "管理員驗證失敗，請重新整理頁面。"

  }
}


// ========================================
// 共用工具
// ========================================

function escapeHtml(value = ""){

  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;")

}

function safeUrl(value){

  if(!value) return ""

  try{

    const url = new URL(String(value).trim())

    if(
      url.protocol !== "https:" &&
      url.protocol !== "http:"
    ){
      return ""
    }

    return url.href

  }catch{
    return ""
  }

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
    hourCycle: "h23"
  })

}


// 台灣時間轉換為 datetime-local

function toLocalInput(value){

  if(!value) return ""

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(value))

  const get = type =>
    parts.find(part => part.type === type)?.value

  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`

}


// datetime-local 固定視為台灣時間

function toDatabaseDate(value){

  if(!value) return null

  return new Date(value + "+08:00").toISOString()

}


// ========================================
// 活動狀態判斷
// ========================================

function getEventStatus(row){

  const now = Date.now()

  if(
    row.end_at &&
    new Date(row.end_at).getTime() <= now
  ){
    return "ended"
  }

  if(!row.is_active){
    return "hidden"
  }

  if(
    row.start_at &&
    new Date(row.start_at).getTime() > now
  ){
    return "upcoming"
  }

  return "active"

}


// ========================================
// 讀取活動
// ========================================

async function loadEvents(){

  const { data, error } = await supabase
    .from("news_events")
    .select("*")
    .order("is_pinned", { ascending: false })
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })

  if(error){

    console.error(error)

    $("eventList").innerHTML = `
      <tr>
        <td colspan="10" class="empty-text">
          活動讀取失敗，請重新整理
        </td>
      </tr>
    `

    return

  }

  eventList = data || []

  renderEvents()

}


// ========================================
// 活動搜尋及篩選
// ========================================

function getVisibleRows(){

  const keyword =
    $("searchEvent").value.trim().toLowerCase()

  const type = $("filterType").value
  const status = $("filterStatus").value

  return eventList.filter(row => {

    if(type && row.event_type !== type){
      return false
    }

    if(status && getEventStatus(row) !== status){
      return false
    }

    const content = `
      ${row.title || ""}
      ${row.description || ""}
    `.toLowerCase()

    return content.includes(keyword)

  })

}


// ========================================
// 渲染活動列表
// ========================================

function renderEvents(){

  const rows = getVisibleRows()

  if(rows.length === 0){

    $("eventList").innerHTML = `
      <tr>
        <td colspan="10" class="empty-text">
          目前沒有符合條件的活動
        </td>
      </tr>
    `

  }else{

    $("eventList").innerHTML = rows.map(row => {

      const status = getEventStatus(row)
      const imageUrl = safeUrl(row.image_url)

      return `
        <tr data-id="${escapeHtml(row.id)}"
            class="${row.is_active ? "" : "is-hidden"}">

          <td>
            ${imageUrl ? `
              <img class="table-cover"
                   src="${escapeHtml(imageUrl)}"
                   loading="lazy"
                   alt="活動封面">
            ` : "-"}
          </td>

          <td class="event-title">
            ${row.is_pinned
              ? '<span class="pin-label">置頂</span><br>'
              : ""}
            ${escapeHtml(row.title)}
          </td>

          <td>
            ${escapeHtml(EVENT_TYPES[row.event_type] || "其他")}
          </td>

          <td class="date-cell">
            ${escapeHtml(formatDate(row.start_at))}
          </td>

          <td class="date-cell">
            ${escapeHtml(formatDate(row.end_at))}
          </td>

          <td>
            <span class="status-tag status-${status}">
              ${STATUS_LABELS[status]}
            </span>
          </td>

          <td>
            ${Number(row.sort_order ?? 9999)}
          </td>

          <td class="center-cell">
            <input type="checkbox"
                   data-action="pin"
                   aria-label="置頂活動"
                   ${row.is_pinned ? "checked" : ""}>
          </td>

          <td class="center-cell">
            <input type="checkbox"
                   data-action="publish"
                   aria-label="公開活動"
                   ${row.is_active ? "checked" : ""}>
          </td>

          <td class="operation-cell">
            <button type="button"
                    class="edit-btn"
                    data-action="edit">
              編輯
            </button>

            <button type="button"
                    class="delete-btn"
                    data-action="delete">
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

}


// ========================================
// 統計區
// ========================================

function updateSummary(){

  $("countTotal").textContent =
    eventList.length

  $("countActive").textContent =
    eventList.filter(
      row => getEventStatus(row) === "active"
    ).length

  $("countUpcoming").textContent =
    eventList.filter(
      row => getEventStatus(row) === "upcoming"
    ).length

  $("countEnded").textContent =
    eventList.filter(
      row => getEventStatus(row) === "ended"
    ).length

}


// ========================================
// 圖片預覽
// ========================================

function clearObjectUrl(){

  if(previewObjectUrl){

    URL.revokeObjectURL(previewObjectUrl)
    previewObjectUrl = null

  }

}

function showImagePreview(url){

  $("imagePreviewWrap").hidden = !url

  if(url){
    $("imagePreview").src = url
  }else{
    $("imagePreview").removeAttribute("src")
  }

}

function handleImageChange(){

  const file = $("eventImage").files[0]

  if(!file) return

  if(!IMAGE_TYPES[file.type]){

    alert("僅支援 JPG、PNG、WEBP 圖片")

    $("eventImage").value = ""
    return

  }

  if(file.size > 5 * 1024 * 1024){

    alert("圖片大小不可超過 5 MB")

    $("eventImage").value = ""
    return

  }

  clearObjectUrl()

  selectedImage = file

  previewObjectUrl = URL.createObjectURL(file)

  showImagePreview(previewObjectUrl)

}

function removeImage(){

  clearObjectUrl()

  selectedImage = null
  currentImageUrl = null

  $("eventImage").value = ""

  showImagePreview("")

}


// ========================================
// 上傳活動圖片
// ========================================

async function uploadImage(file){

  const extension = IMAGE_TYPES[file.type]

  const filePath =
    `events/${crypto.randomUUID()}.${extension}`

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(filePath, file, {
      cacheControl: "3600",
      contentType: file.type,
      upsert: false
    })

  if(error) throw error

  const { data } = supabase.storage
    .from(BUCKET)
    .getPublicUrl(filePath)

  return {
    path: filePath,
    url: data.publicUrl
  }

}


// ========================================
// 新增及儲存活動
// ========================================

async function saveEvent(event){

  event.preventDefault()

  if(busy || !authorized) return

  const title = $("eventTitle").value.trim()
  const eventType = $("eventType").value

  const rawUrl = $("eventUrl").value.trim()
  const eventUrl = safeUrl(rawUrl)

  const sortOrder =
    Number($("sortOrder").value || 9999)

  if(!title){
    alert("請輸入活動名稱")
    return
  }

  if(!Object.hasOwn(EVENT_TYPES, eventType)){
    alert("請確認活動類型")
    return
  }

  if(!Number.isInteger(sortOrder)){
    alert("排序必須為整數")
    return
  }

  if(rawUrl && !eventUrl){
    alert("請輸入正確的活動網址")
    return
  }

  let startAt
  let endAt

  try{

    startAt = toDatabaseDate($("startAt").value)
    endAt = toDatabaseDate($("endAt").value)

  }catch{

    alert("請確認開始及結束時間")
    return

  }

  if(
    startAt &&
    endAt &&
    new Date(endAt) <= new Date(startAt)
  ){
    alert("結束時間必須晚於開始時間")
    return
  }

  const isActive = $("isActive").checked

  if(
    isActive &&
    endAt &&
    new Date(endAt).getTime() <= Date.now()
  ){
    if(!confirm(
      "此活動已超過結束時間，公開後仍不會顯示於前台，確定儲存？"
    )){
      return
    }
  }

  setBusy(true)

  let uploadedImage = null
  let saved = false

  try{

    let imageUrl = currentImageUrl

    if(selectedImage){

      uploadedImage =
        await uploadImage(selectedImage)

      imageUrl = uploadedImage.url

    }

    const payload = {
      title,
      event_type: eventType,
      description: $("eventDescription").value.trim(),
      image_url: imageUrl || null,
      event_url: eventUrl || null,
      button_text:
        $("buttonText").value.trim() || "查看活動",
      start_at: startAt,
      end_at: endAt,
      is_pinned: $("isPinned").checked,
      is_active: isActive,
      sort_order: sortOrder
    }

    let result

    if(editingId){

      result = await supabase
        .from("news_events")
        .update(payload)
        .eq("id", editingId)
        .select()
        .single()

    }else{

      result = await supabase
        .from("news_events")
        .insert(payload)
        .select()
        .single()

    }

    if(result.error) throw result.error

    saved = true

    alert(editingId ? "活動修改成功" : "活動新增成功")

    resetForm()

    await loadEvents()

  }catch(error){

    console.error(error)

    // 資料未儲存時，嘗試清理本次新上傳的圖片
    if(uploadedImage && !saved){

      try{

        const { error: cleanupError } =
          await supabase.storage
            .from(BUCKET)
            .remove([uploadedImage.path])

        if(cleanupError){
          console.error("圖片清理失敗", cleanupError)
        }

      }catch(cleanupError){

        console.error("圖片清理失敗", cleanupError)

      }

    }

    alert("儲存失敗：" + error.message)

  }finally{

    setBusy(false)

  }

}


// ========================================
// 編輯活動
// ========================================

function editEvent(id){

  if(busy || !authorized) return

  const row = eventList.find(item => item.id === id)

  if(!row) return

  if(
    editingId !== id &&
    (
      editingId ||
      $("eventTitle").value.trim() ||
      $("eventDescription").value.trim() ||
      selectedImage
    ) &&
    !confirm("切換活動將放棄目前尚未儲存的表單內容，確定繼續？")
  ){
    return
  }

  resetForm()

  editingId = id

  $("eventTitle").value = row.title || ""
  $("eventType").value = row.event_type
  $("eventDescription").value = row.description || ""

  $("sortOrder").value = row.sort_order ?? 9999

  $("eventUrl").value = row.event_url || ""
  $("buttonText").value = row.button_text || "查看活動"

  $("startAt").value = toLocalInput(row.start_at)
  $("endAt").value = toLocalInput(row.end_at)

  $("isPinned").checked = row.is_pinned
  $("isActive").checked = row.is_active

  currentImageUrl = row.image_url || null

  showImagePreview(safeUrl(currentImageUrl))

  $("formTitle").textContent = "編輯活動"

  $("saveEventBtn").textContent = "儲存修改"

  $("cancelEditBtn").hidden = false

  $("eventFormCard").scrollIntoView({
    behavior: "smooth",
    block: "start"
  })

}


// ========================================
// 快速切換公開及置頂
// ========================================

async function updateFlag(id, field, value){

  if(busy || !authorized) return

  if(!["is_active", "is_pinned"].includes(field)){
    return
  }

  setBusy(true)

  try{

    const { error } = await supabase
      .from("news_events")
      .update({ [field]: value })
      .eq("id", id)
      .select("id")
      .single()

    if(error) throw error

    // 同步正在編輯的表單
    if(editingId === id){

      if(field === "is_active"){
        $("isActive").checked = value
      }

      if(field === "is_pinned"){
        $("isPinned").checked = value
      }

    }

    await loadEvents()

  }catch(error){

    console.error(error)

    alert("更新失敗：" + error.message)

    renderEvents()

  }finally{

    setBusy(false)

  }

}


// ========================================
// 刪除活動
// ========================================

async function deleteEvent(id){

  if(busy || !authorized) return

  const row = eventList.find(item => item.id === id)

  if(!row) return

  if(!confirm(
    `確定永久刪除此活動？\n${row.title}`
  )){
    return
  }

  setBusy(true)

  try{

    const { error } = await supabase
      .from("news_events")
      .delete()
      .eq("id", id)
      .select("id")
      .single()

    if(error) throw error

    if(editingId === id){
      resetForm()
    }

    await loadEvents()

    alert("活動已刪除")

  }catch(error){

    console.error(error)

    alert("刪除失敗：" + error.message)

  }finally{

    setBusy(false)

  }

}


// ========================================
// 重置表單
// ========================================

function resetForm(){

  $("eventForm").reset()

  editingId = null

  removeImage()

  $("formTitle").textContent = "＋ 新增活動"

  $("saveEventBtn").textContent = "新增活動"

  $("cancelEditBtn").hidden = true

}


// ========================================
// 防止重複操作
// ========================================

function setBusy(value){

  busy = value

  $("adminContent").inert = value

  $("saveEventBtn").disabled = value

}


// ========================================
// 事件綁定
// ========================================

function setupEvents(){

  $("eventForm").addEventListener(
    "submit", saveEvent
  )

  $("eventImage").addEventListener(
    "change", handleImageChange
  )

  $("removeImageBtn").addEventListener(
    "click", removeImage
  )

  $("cancelEditBtn").addEventListener(
    "click", () => {

      if(confirm("確定取消編輯？尚未儲存的修改將不會保留。")){
        resetForm()
      }

    }
  )

  $("searchEvent").addEventListener(
    "input", renderEvents
  )

  $("filterType").addEventListener(
    "change", renderEvents
  )

  $("filterStatus").addEventListener(
    "change", renderEvents
  )

  $("eventList").addEventListener("click", event => {

    const button =
      event.target.closest("button[data-action]")

    if(!button) return

    const row = button.closest("tr[data-id]")

    if(!row) return

    if(button.dataset.action === "edit"){
      editEvent(row.dataset.id)
    }

    if(button.dataset.action === "delete"){
      deleteEvent(row.dataset.id)
    }

  })

  $("eventList").addEventListener("change", event => {

    const input = event.target

    const row = input.closest("tr[data-id]")

    if(!row) return

    if(input.dataset.action === "publish"){

      updateFlag(
        row.dataset.id,
        "is_active",
        input.checked
      )

    }

    if(input.dataset.action === "pin"){

      updateFlag(
        row.dataset.id,
        "is_pinned",
        input.checked
      )

    }

  })

}