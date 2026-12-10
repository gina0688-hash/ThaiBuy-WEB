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
// 複製銀行帳號
// ======================================

async function copyBankAccount(){

  if(!isValid) return

  const bankAccount =
    document.getElementById("bankAccountBox")
      .textContent.trim()

  try{

    await navigator.clipboard.writeText(bankAccount)

    alert("銀行帳號已複製")

  }catch(error){

    console.error("複製銀行帳號失敗：", error)

    alert("複製失敗，請手動複製銀行帳號")

  }

}