/* =========================================
   ThaiBuy 訂單完成頁
   ========================================= */

// 取得網址中的訂單資料

const params = new URLSearchParams(window.location.search)

const orderNumber = params.get("orderNumber")?.trim() || ""
const rawAmount = params.get("amount")
const amount = Number(rawAmount)


// 檢查網址參數

const isValid =
  orderNumber !== "" &&
  rawAmount !== null &&
  rawAmount.trim() !== "" &&
  Number.isFinite(amount) &&
  amount >= 0


// 顯示訂單資料

if(isValid){

  document.getElementById("orderNumberBox").textContent =
    orderNumber

document.getElementById("amountBox").textContent =
  `TWD $${amount.toLocaleString("zh-TW")}`


// ======================================
// 零元訂單：等待購得通知
// ======================================

if(amount === 0){

  // 修改訂單成功提示
  document.querySelector(".tb-success-heading p").textContent =
    "目前無須付款，請等待購得通知。"

  // 修改金額標題
  document.querySelector(".tb-success-amount-label").textContent =
    "目前應付金額"

  // 隱藏付款資訊、複製金額按鈕及綠界連結
  document.querySelector(".tb-success-bank").style.display =
    "none"

  // 將原本的付款提醒替換成購得通知
  document.querySelector(".tb-success-reminder").innerHTML = `
    <h2>請等待購得通知</h2>

    <ol>
      <li>
        <strong>本筆訂單目前無須付款，請勿提前匯款。</strong>
      </li>

      <li>
        待商品確認購得後，將另行通知付款資訊，
        請收到通知後再進行付款。
      </li>

      <li>
        請妥善保留訂單編號，以利後續查詢。
      </li>
    </ol>
  `

}

}else{

  document.getElementById("orderNumberBox").textContent =
    "查無訂單編號"

  document.getElementById("amountBox").textContent =
    "—"

  document.querySelector(".tb-success-heading h1").textContent =
    "無法顯示訂單資訊"

  document.querySelector(".tb-success-heading p").textContent =
    "請前往訂單查詢確認您的訂單及付款資訊。"

  document.querySelector(".tb-success-icon").style.display =
    "none"

  document.querySelector(".tb-success-bank").style.display =
    "none"

  document.querySelector(".tb-success-reminder").style.display =
    "none"

  document.querySelector(".tb-success-order button").disabled =
    true

}


// ======================================
// 複製訂單編號
// ======================================

async function copyOrderNumber(){

  if(!isValid) return

  try{

    await navigator.clipboard.writeText(orderNumber)

    alert("訂單編號已複製")

  }catch(error){

    console.error("複製訂單編號失敗：", error)

    alert("複製失敗，請手動複製訂單編號")

  }

}

// ======================================
// 複製付款金額
// ======================================

async function copyPaymentAmount(){

  if(!isValid || amount <= 0) return

  try{

    await navigator.clipboard.writeText(String(amount))

    alert("付款金額已複製")

  }catch(error){

    console.error("複製付款金額失敗：", error)

    alert("複製失敗，請手動輸入付款金額")

  }

}