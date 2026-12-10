import { supabase } from "./supabase.js"


// ========================================
// 活動類型
// ========================================

const EVENT_TYPES = {

  announcement: "一般公告",
  promotion: "優惠活動",
  giveaway: "抽獎活動",
  group_buy: "限定開團",
  holiday: "休假公告",
  other: "其他活動"

}

const $ = id => document.getElementById(id)

let loading = false

loadNewsEvents()


// 每分鐘重新確認活動狀態

setInterval(loadNewsEvents, 60000)


// 回到頁面時重新確認

document.addEventListener("visibilitychange", () => {

  if(!document.hidden){
    loadNewsEvents()
  }

})


// ========================================
// 讀取公開活動
// ========================================

async function loadNewsEvents(){

  if(loading) return

  loading = true

  try{

    const { data, error } = await supabase
      .from("news_events")
      .select(`
        id,
        title,
        event_type,
        description,
        image_url,
        event_url,
        button_text,
        start_at,
        end_at,
        is_pinned,
        sort_order,
        created_at
      `)
      .eq("is_active", true)
      .or(`end_at.is.null,end_at.gt.${new Date().toISOString()}`)
      .order("is_pinned", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })

    if(error) throw error

    const now = Date.now()

    const events = (data || []).filter(row => {

      if(!row.end_at){
        return true
      }

      return new Date(row.end_at).getTime() > now

    })

    renderNewsEvents(events)

  }catch(error){

    console.error("活動讀取失敗：", error)

    $("newsLoading").hidden = true
    $("newsEventList").hidden = true
    $("emptyState").hidden = true
    $("newsError").hidden = false

  }finally{

    loading = false

  }

}


// ========================================
// 活動狀態
// ========================================

function getEventStatus(row){

  const now = Date.now()

  if(
    row.start_at &&
    new Date(row.start_at).getTime() > now
  ){
    return {
      value: "upcoming",
      label: "即將開始"
    }
  }

  if(!row.start_at && !row.end_at){

    return {
      value: "active",
      label: "最新公告"
    }

  }

  return {
    value: "active",
    label: "進行中"
  }

}


// ========================================
// 日期格式
// ========================================

function formatDate(value){

  if(!value) return ""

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


// ========================================
// 活動日期顯示
// ========================================

function renderEventDate(row){

  if(!row.start_at && !row.end_at){
    return ""
  }

  let content = ""

  if(row.start_at){

    content += `
      <div>
        開始時間：${escapeHtml(formatDate(row.start_at))}
      </div>
    `

  }

  if(row.end_at){

    content += `
      <div>
        結束時間：${escapeHtml(formatDate(row.end_at))}
      </div>
    `

  }

  return `
    <div class="news-event-date">
      ${content}
    </div>
  `

}


// ========================================
// 渲染前台活動
// ========================================

function renderNewsEvents(events){

  const eventList = $("newsEventList")

  $("newsLoading").hidden = true
  $("newsError").hidden = true


  // 沒有公開活動

  if(events.length === 0){

    eventList.innerHTML = ""
    eventList.hidden = true

    $("emptyState").hidden = false

    return

  }


  // 有公開活動

  $("emptyState").hidden = true

  eventList.hidden = false


  eventList.innerHTML = events.map(row => {

    const status = getEventStatus(row)

    const imageUrl = safeUrl(row.image_url)

    const eventUrl = safeUrl(row.event_url)

    return `

      <article class="news-event-item">


        ${imageUrl ? `

          <img
            class="news-event-cover"
            src="${escapeHtml(imageUrl)}"
            alt="${escapeHtml(row.title)}"
            loading="lazy"
          >

        ` : ""}


        <div class="news-event-content">


          <div class="news-event-tags">


            ${row.is_pinned ? `
              <span class="news-event-pin">
                ♡ 置頂
              </span>
            ` : ""}


            <span class="news-event-type">

              ${escapeHtml(
                EVENT_TYPES[row.event_type] || "其他活動"
              )}

            </span>


            <span class="news-event-status ${status.value}">

              ${escapeHtml(status.label)}

            </span>


          </div>


          <h3 class="news-event-title">

            ${escapeHtml(row.title)}

          </h3>


          ${renderEventDate(row)}


          ${row.description ? `

            <div class="news-event-description">${escapeHtml(row.description)}</div>

          ` : ""}


          ${eventUrl ? `

            <a
              class="news-event-link"
              href="${escapeHtml(eventUrl)}"
              target="_blank"
              rel="noopener noreferrer"
            >

              ${escapeHtml(
                row.button_text || "查看活動"
              )}

              <span>→</span>

            </a>

          ` : ""}


        </div>

      </article>

    `

  }).join("")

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
// URL 安全處理
// ========================================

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